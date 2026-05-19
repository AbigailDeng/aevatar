import { ArrowLeftOutlined, PlusOutlined } from '@ant-design/icons';
import { Alert, Button, Input, Space, Typography, message, theme } from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React from 'react';
import { loadRestorableAuthSession } from '@/shared/auth/session';
import { history } from '@/shared/navigation/history';
import { buildTeamDetailHref, buildTeamsHref } from '@/shared/navigation/teamRoutes';
import { studioApi } from '@/shared/studio/api';
import { AevatarPageShell, AevatarPanel } from '@/shared/ui/aevatarPageShells';
import { describeError } from '@/shared/ui/errorText';
import { resolveStudioScopeContext } from '../scopes/components/resolvedScope';
import {
  buildScopeHref,
  readScopeQueryDraft,
} from '../scopes/components/scopeQuery';

const topActionButtonStyle: React.CSSProperties = {
  borderRadius: 16,
  height: 40,
  paddingInline: 18,
};

const secondaryActionButtonStyle: React.CSSProperties = {
  borderRadius: 16,
  height: 40,
  paddingInline: 16,
};

const formPanelStyle: React.CSSProperties = {
  maxWidth: 760,
};

const formStackStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 18,
  maxWidth: 640,
};

const fieldStackStyle: React.CSSProperties = {
  display: 'grid',
  gap: 8,
};

const inputStyle: React.CSSProperties = {
  borderRadius: 12,
  minHeight: 44,
};

const actionRowStyle: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 10,
  paddingTop: 4,
};

const primaryFormActionButtonStyle: React.CSSProperties = {
  borderRadius: 16,
  height: 44,
  paddingInline: 20,
};

function trimOptional(value: string | null | undefined): string {
  return value?.trim() ?? '';
}

function readCreateTeamDraftFromLocation(): {
  readonly teamName: string;
} {
  if (typeof window === 'undefined') {
    return {
      teamName: '',
    };
  }

  const params = new URLSearchParams(window.location.search);
  return {
    teamName: params.get('teamName')?.trim() ?? '',
  };
}

const TeamCreatePage: React.FC = () => {
  const queryClient = useQueryClient();
  const { token } = theme.useToken();
  const initialDraft = React.useMemo(readCreateTeamDraftFromLocation, []);
  const [routeScopeId, setRouteScopeId] = React.useState(
    () => readScopeQueryDraft().scopeId.trim(),
  );
  const [teamName, setTeamName] = React.useState(initialDraft.teamName);
  const [teamDescription, setTeamDescription] = React.useState('');
  const [isCreatingTeam, setIsCreatingTeam] = React.useState(false);
  const hasInitializedScopeFromResolvedSession = React.useRef(false);
  const authSessionQuery = useQuery({
    queryKey: ['scopes', 'auth-session'],
    queryFn: () => studioApi.getAuthSession(),
    retry: false,
  });
  const localScopeId = trimOptional(loadRestorableAuthSession()?.user.sub);
  const locallyResolvedScope = React.useMemo(() => {
    if (!localScopeId) {
      return null;
    }

    return {
      scopeId: localScopeId,
      scopeSource: 'local-session',
    };
  }, [localScopeId]);
  const resolvedScope = React.useMemo(
    () => resolveStudioScopeContext(authSessionQuery.data) ?? locallyResolvedScope,
    [authSessionQuery.data, locallyResolvedScope],
  );
  React.useEffect(() => {
    if (!resolvedScope?.scopeId) {
      return;
    }
    if (hasInitializedScopeFromResolvedSession.current) {
      return;
    }

    hasInitializedScopeFromResolvedSession.current = true;
    setRouteScopeId((currentScopeId) =>
      currentScopeId.trim() ? currentScopeId : resolvedScope.scopeId,
    );
  }, [resolvedScope?.scopeId]);
  const scopeId = routeScopeId || resolvedScope?.scopeId?.trim() || '';
  const routeParams = React.useMemo(
    () => ({
      teamName: teamName.trim() || undefined,
    }),
    [teamName],
  );
  React.useEffect(() => {
    const nextPath = buildScopeHref(
      '/teams/new',
      { scopeId },
      routeParams,
    );
    const currentPath =
      typeof window === 'undefined'
        ? ''
        : `${window.location.pathname}${window.location.search}`;
    if (nextPath !== currentPath) {
      history.replace(nextPath);
    }
  }, [routeParams, scopeId]);
  const authSessionIssue = React.useMemo(() => {
    if (!authSessionQuery.isError) {
      return '';
    }

    return describeError(
      authSessionQuery.error,
      '登录状态暂时不可用，请刷新后重试。',
    );
  }, [authSessionQuery.error, authSessionQuery.isError]);
  const canCreateTeam = Boolean(scopeId && teamName.trim());
  const handleCreateTeam = async () => {
    if (!canCreateTeam || isCreatingTeam) {
      return;
    }

    setIsCreatingTeam(true);
    try {
      const team = await studioApi.createTeam({
        scopeId,
        displayName: teamName.trim(),
        description: teamDescription.trim() || undefined,
      });
      queryClient.setQueryData(
        ['teams', 'team-summary', team.scopeId, team.teamId],
        team,
      );
      await queryClient.invalidateQueries({
        queryKey: ['teams', 'roster', team.scopeId],
      });
      void message.success('已创建 Team。');
      history.push(
        buildTeamDetailHref({
          scopeId: team.scopeId,
          teamId: team.teamId,
        }),
      );
    } catch (error) {
      const errorMessage =
        error instanceof Error && error.message.trim()
          ? error.message
          : '创建 Team 失败。';
      void message.error(errorMessage);
    } finally {
      setIsCreatingTeam(false);
    }
  };

  const titleNode = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Typography.Text
        style={{
          color: token.colorTextSecondary,
          fontSize: 14,
        }}
      >
        Aevatar / Teams
      </Typography.Text>
      <Typography.Title
        level={1}
        style={{
          margin: 0,
        }}
      >
        Create Team
      </Typography.Title>
    </div>
  );

  return (
    <AevatarPageShell
      extra={
        <Space wrap>
          <Button
            disabled={!canCreateTeam}
            icon={<PlusOutlined />}
            loading={isCreatingTeam}
            onClick={() => void handleCreateTeam()}
            style={topActionButtonStyle}
            type="primary"
          >
            Create Team
          </Button>
        </Space>
      }
      layoutMode="document"
      title={titleNode}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {authSessionIssue ? (
          <Alert
            description={
              resolvedScope?.scopeId
                ? `${authSessionIssue} 已使用本地登录信息继续创建 Team。`
                : authSessionIssue
            }
            showIcon
            title={
              resolvedScope?.scopeId
                ? '当前登录态校验失败，已使用本地登录信息'
                : '当前登录态校验失败'
            }
            type="warning"
          />
        ) : null}

        {!scopeId ? (
          <Alert
            showIcon
            title="当前登录状态还没有解析出可用的团队范围，请刷新后重试。"
            type="info"
          />
        ) : null}

        <AevatarPanel
          layoutMode="document"
          padding={20}
          style={formPanelStyle}
          title="团队信息"
        >
          <div style={formStackStyle}>
            <div style={fieldStackStyle}>
              <Typography.Text strong>Team name</Typography.Text>
              <Input
                aria-label="Team name"
                disabled={isCreatingTeam}
                onChange={(event) => setTeamName(event.target.value)}
                placeholder="例如：订单助手团队"
                style={inputStyle}
                value={teamName}
              />
            </div>
            <div style={fieldStackStyle}>
              <Typography.Text strong>Description</Typography.Text>
              <Input
                aria-label="Team description"
                disabled={isCreatingTeam}
                onChange={(event) => setTeamDescription(event.target.value)}
                placeholder="这个 Team 负责什么"
                style={inputStyle}
                value={teamDescription}
              />
            </div>
            <div style={actionRowStyle}>
              <Button
                disabled={!canCreateTeam}
                icon={<PlusOutlined />}
                loading={isCreatingTeam}
                onClick={() => void handleCreateTeam()}
                style={primaryFormActionButtonStyle}
                type="primary"
              >
                Create Team
              </Button>
              <Button
                icon={<ArrowLeftOutlined />}
                onClick={() => history.push(buildTeamsHref())}
                style={secondaryActionButtonStyle}
              >
                Back to My Teams
              </Button>
            </div>
          </div>
        </AevatarPanel>
      </div>
    </AevatarPageShell>
  );
};

export default TeamCreatePage;
