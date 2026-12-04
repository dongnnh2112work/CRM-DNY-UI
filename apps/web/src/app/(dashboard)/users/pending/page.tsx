"use client";

import { Alert, App, Button, Modal, Popconfirm, Select, Space, Tag, Typography } from "antd";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { formatDisplayDate } from "@/lib/format-date";
import { apiErrorMessage } from "@/lib/http/message";
import { fetchAllPages, unwrapList } from "@/lib/http/paging";
import { useNotifications } from "@/lib/notifications-store";
import { useSession } from "@/lib/session/session-provider";
import { useT } from "@/lib/use-t";
import {
  identityAdminApi,
  type IdentityRole,
  type IdentityUser,
} from "@/modules/identity-admin/api";

function formatWhen(iso?: string) {
  return formatDisplayDate(iso);
}

/** Pre-select the role the user already holds (e.g. the signup default), only if it still exists. */
function initialRoleCode(user: IdentityUser | null, roles: IdentityRole[]): string | undefined {
  const codes = new Set(roles.map((r) => r.code));
  return user?.roleCodes?.find((code) => codes.has(code));
}

function isRoleNotFoundError(err: unknown): boolean {
  return apiErrorMessage(err, "").toLowerCase().includes("rolecodes not found");
}

export default function PendingUsersPage() {
  const t = useT();
  const { message } = App.useApp();
  const { can } = useSession();
  const { refreshInbox } = useNotifications();
  const allowed = can("user.manage");
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<IdentityUser[]>([]);
  const [approving, setApproving] = useState<IdentityUser | null>(null);
  const [roleCode, setRoleCode] = useState<string | undefined>(undefined);
  const [roles, setRoles] = useState<IdentityRole[]>([]);
  const [rolesLoading, setRolesLoading] = useState(false);
  const [rolesError, setRolesError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  /** Always read roles from GET /roles so roles created on the Permissions page show up. */
  const loadRoles = useCallback(async (): Promise<IdentityRole[]> => {
    setRolesLoading(true);
    setRolesError(null);
    try {
      const rows = await fetchAllPages<IdentityRole>((page, pageSize) =>
        identityAdminApi.listRoles({ page, pageSize }),
      );
      setRoles(rows);
      return rows;
    } catch (err) {
      setRoles([]);
      setRolesError(apiErrorMessage(err, t("user.approveRolesLoadFailed")));
      return [];
    } finally {
      setRolesLoading(false);
    }
  }, [t]);

  const openApprove = async (user: IdentityUser) => {
    setApproving(user);
    setRoleCode(undefined);
    const rows = await loadRoles();
    setRoleCode(initialRoleCode(user, rows));
  };

  const roleOptions = useMemo(
    () =>
      roles.map((r) => ({
        value: r.code,
        label: r.name && r.name !== r.code ? `${r.name} (${r.code})` : r.code,
      })),
    [roles],
  );

  const load = useCallback(async () => {
    if (!allowed) return;
    setLoading(true);
    try {
      const res = await identityAdminApi.listUsers({ status: "PENDING_APPROVAL", page: 1, pageSize: 50 });
      setItems(unwrapList(res));
    } catch (err) {
      setItems([]);
      message.error(apiErrorMessage(err, t("user.pendingForbidden")));
    } finally {
      setLoading(false);
    }
  }, [allowed, message, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const approve = async () => {
    if (!approving) return;
    if (!roleCode) {
      message.error(t("user.selectRole"));
      return;
    }
    if (!roles.some((r) => r.code === roleCode)) {
      message.error(t("user.approveRoleMissing", { code: roleCode }));
      void loadRoles();
      setRoleCode(undefined);
      return;
    }
    setSaving(true);
    try {
      await identityAdminApi.setUserRoles(approving.id, [roleCode]);
      await identityAdminApi.updateUser(approving.id, { status: "ACTIVE" });
      message.success(t("user.approvedToast"));
      refreshInbox();
      setApproving(null);
      setRoleCode(undefined);
      await load();
    } catch (err) {
      if (isRoleNotFoundError(err)) {
        // Role was removed/renamed on the server after the list loaded: say which one and refresh.
        message.error(t("user.approveRoleMissing", { code: roleCode }));
        setRoleCode(undefined);
        void loadRoles();
      } else {
        message.error(apiErrorMessage(err, t("user.approveFailed")));
      }
    } finally {
      setSaving(false);
    }
  };

  const reject = async (user: IdentityUser) => {
    try {
      await identityAdminApi.updateUser(user.id, { status: "SUSPENDED" });
      message.success(t("user.rejectedToast"));
      refreshInbox();
      await load();
    } catch (err) {
      message.error(apiErrorMessage(err, t("user.approveFailed")));
    }
  };

  if (!allowed) {
    return (
      <>
        <PageHeader breadcrumbs={[{ title: t("nav.users"), href: "/users" }, { title: t("user.pendingTitle") }]} />
        <div style={{ padding: 24 }}>
          <Typography.Text type="secondary">{t("user.pendingForbidden")}</Typography.Text>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        breadcrumbs={[{ title: t("nav.users"), href: "/users" }, { title: t("user.pendingTitle") }]}
        primaryAction={{ label: t("auth.checkAgain"), onClick: () => void load() }}
      />
      <DataTable<IdentityUser>
        rowKey="id"
        loading={loading}
        columns={[
          {
            title: t("common.email"),
            dataIndex: "email",
          },
          {
            title: t("common.fullName"),
            dataIndex: "displayName",
            render: (v: string) => v || "—",
          },
          {
            title: t("user.createdAt"),
            dataIndex: "createdAt",
            render: (v?: string) => formatWhen(v),
          },
          {
            title: t("common.status"),
            dataIndex: "status",
            render: (s: string) => <Tag color="gold">{s}</Tag>,
          },
          {
            title: t("common.actions"),
            key: "actions",
            render: (_, row) => (
              <Space>
                <Button
                  type="primary"
                  size="small"
                  onClick={() => void openApprove(row)}
                >
                  {t("user.approve")}
                </Button>
                <Popconfirm
                  title={t("user.rejectConfirm")}
                  okText={t("user.reject")}
                  cancelText={t("common.cancel")}
                  okButtonProps={{ danger: true }}
                  onConfirm={() => void reject(row)}
                >
                  <Button danger size="small">
                    {t("user.reject")}
                  </Button>
                </Popconfirm>
              </Space>
            ),
          },
        ]}
        dataSource={items}
        columnManagerKey="pending-users"
        emptyDescription={t("user.pendingEmpty")}
      />

      <Modal
        title={t("user.approveTitle")}
        open={Boolean(approving)}
        onCancel={() => setApproving(null)}
        onOk={() => void approve()}
        okText={t("common.confirm")}
        confirmLoading={saving}
        okButtonProps={{ disabled: !roleCode || rolesLoading }}
        destroyOnHidden
      >
        <Typography.Paragraph type="secondary">{t("user.approveHint")}</Typography.Paragraph>
        {approving ? (
          <Typography.Paragraph>
            {approving.displayName || "—"} · {approving.email}
          </Typography.Paragraph>
        ) : null}
        <Typography.Text>{t("user.approveRole")}</Typography.Text>
        <div style={{ marginTop: 8 }}>
          <Select
            style={{ width: "100%" }}
            value={roleCode}
            onChange={(v: string) => setRoleCode(v)}
            loading={rolesLoading}
            showSearch
            optionFilterProp="label"
            placeholder={t("user.selectRole")}
            notFoundContent={rolesLoading ? undefined : t("user.approveNoRoles")}
            options={roleOptions}
          />
        </div>
        {rolesError ? (
          <Alert
            style={{ marginTop: 12 }}
            type="error"
            showIcon
            message={rolesError}
            action={
              <Button size="small" onClick={() => void loadRoles()}>
                {t("user.approveRetry")}
              </Button>
            }
          />
        ) : null}
      </Modal>
    </>
  );
}
