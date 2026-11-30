"use client";

import { Alert, App, Checkbox, Empty, Input, Modal, Space, Spin, Typography } from "antd";
import { useEffect, useMemo, useState } from "react";
import { ds } from "@/lib/design-tokens";
import { apiErrorMessage } from "@/lib/http/message";
import { ApiError } from "@/lib/http/errors";
import type { MessageKey } from "@/lib/i18n";
import { PERMISSION } from "@/lib/rbac";
import { useSession } from "@/lib/session/session-provider";
import { useT } from "@/lib/use-t";
import {
  identityAdminApi,
  type IdentityPermission,
  type IdentityPermissionGroup,
} from "@/modules/identity-admin/api";
import { groupPermissionCodes, permissionMatchesQuery, permissionResourceTitleKey } from "@/lib/permission-catalog";
import { formatViewGaps, missingViewPermissions } from "@/lib/permission-consistency";
import { applyPermissionImplies, applyVisiblePermissionChange, impliedLockedCodes } from "@/lib/permission-implies";
import { permissionCodesOf, unwrapIdentityEntity } from "@/modules/identity-admin/map-to-ui";
import { PermissionLabel } from "@/components/users/permission-label";

function slugifyGroupCode(label: string) {
  const base = label
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  return base ? `custom.${base}` : `custom.${Date.now()}`;
}

const IMPLIED_LOCK_HINT: Partial<Record<string, MessageKey>> = {
  [PERMISSION.serviceArchive]: "user.permImplied.service.archive",
};

function catalogCodes(items: IdentityPermission[]): IdentityPermission[] {
  const seen = new Set<string>();
  const rows: IdentityPermission[] = [];
  for (const item of items) {
    const code = item.code?.trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    rows.push({ ...item, code });
  }
  return rows.sort((a, b) => a.code.localeCompare(b.code));
}

export function PermissionGroupEditor({
  open,
  onClose,
  group,
  catalog,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  group: IdentityPermissionGroup | null;
  catalog: IdentityPermission[];
  onSaved: (next: IdentityPermissionGroup) => void;
}) {
  const t = useT();
  const { message } = App.useApp();
  const { can } = useSession();
  const canManage = can(PERMISSION.permissionManage);
  const isCreate = !group;
  const permissions = useMemo(() => catalogCodes(catalog), [catalog]);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [codeTouched, setCodeTouched] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setCodeTouched(false);
    if (!group) {
      setName("");
      setCode("");
      setPicked([]);
      return;
    }
    setName(group.name || group.code);
    setCode(group.code);
    const existing = permissionCodesOf(group);
    if (existing.length) {
      setPicked(applyPermissionImplies(existing));
      return;
    }
    setLoadingDetail(true);
    void identityAdminApi
      .getPermissionGroup(group.id)
      .then((raw) => {
        const detail = unwrapIdentityEntity<IdentityPermissionGroup>(raw) ?? raw;
        setPicked(applyPermissionImplies(permissionCodesOf(detail)));
      })
      .catch(() => setPicked([]))
      .finally(() => setLoadingDetail(false));
  }, [open, group]);

  const viewGaps = useMemo(() => missingViewPermissions(applyPermissionImplies(picked)), [picked]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return permissions.filter((item) => {
      if (permissionMatchesQuery(item.code, query, t)) return true;
      return Boolean(q && (item.description ?? "").toLowerCase().includes(q));
    });
  }, [permissions, query, t]);
  const grouped = useMemo(() => groupPermissionCodes(filtered), [filtered]);
  const locked = useMemo(() => impliedLockedCodes(picked), [picked]);

  const onSave = async () => {
    const label = name.trim();
    const nextCode = (isCreate ? code.trim() : group.code).toLowerCase();
    if (!label) {
      message.warning(t("user.enterGroupName"));
      return;
    }
    if (isCreate && !nextCode) {
      message.warning(t("user.enterGroupCode"));
      return;
    }
    setSaving(true);
    try {
      let saved: IdentityPermissionGroup;
      if (isCreate) {
        const created = unwrapIdentityEntity<IdentityPermissionGroup>(
          await identityAdminApi.createPermissionGroup({ code: nextCode, name: label }),
        );
        if (!created?.id) throw new Error(t("user.groupSaveFailed"));
        saved = created;
      } else {
        saved = group;
      }
      const selected = applyPermissionImplies(picked);
      const registered = new Set(catalog.filter((item) => item.id).map((item) => item.code));
      for (const permissionCode of selected) {
        if (registered.has(permissionCode)) continue;
        try {
          await identityAdminApi.createPermission({ code: permissionCode });
        } catch (err) {
          if (!(err instanceof ApiError) || err.statusCode !== 409) throw err;
        }
      }
      const updated = unwrapIdentityEntity<IdentityPermissionGroup>(
        await identityAdminApi.setGroupPermissions(saved.id, selected),
      );
      onSaved({
        ...saved,
        ...updated,
        name: label,
        code: saved.code,
        permissions: selected,
      });
      message.success(isCreate ? t("user.groupCreated", { name: label }) : t("user.groupUpdated", { name: label }));
      onClose();
    } catch (err) {
      message.error(apiErrorMessage(err, t("user.groupSaveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={isCreate ? t("user.createGroup") : t("user.editGroup")}
      open={open}
      onCancel={onClose}
      width={720}
      centered
      okText={t("common.save")}
      cancelText={t("common.cancel")}
      confirmLoading={saving}
      okButtonProps={{ disabled: !canManage || loadingDetail }}
      onOk={() => void onSave()}
      destroyOnHidden
    >
      {!canManage ? (
        <Alert type="warning" showIcon style={{ marginBottom: 12 }} title={t("user.groupNeedPermManage")} />
      ) : null}
      {viewGaps.length > 0 ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          title={t("user.groupViewGap", { detail: formatViewGaps(viewGaps) })}
        />
      ) : null}
      <Space direction="vertical" size={12} style={{ width: "100%" }}>
        <div>
          <Typography.Text type="secondary" style={{ fontSize: ds.fontSize.bodySm }}>
            {t("user.groupName")}
          </Typography.Text>
          <Input
            value={name}
            placeholder={t("user.groupNamePh")}
            disabled={!canManage || !isCreate}
            onChange={(e) => {
              const next = e.target.value;
              setName(next);
              if (isCreate && !codeTouched) setCode(slugifyGroupCode(next));
            }}
          />
        </div>
        <div>
          <Typography.Text type="secondary" style={{ fontSize: ds.fontSize.bodySm }}>
            {t("user.groupCode")}
          </Typography.Text>
          <Input
            value={code}
            placeholder={t("user.groupCodePh")}
            disabled={!canManage || !isCreate}
            onChange={(e) => {
              setCodeTouched(true);
              setCode(e.target.value);
            }}
          />
        </div>
        <div>
          <Typography.Text type="secondary" style={{ fontSize: ds.fontSize.bodySm }}>
            {t("user.groupPerms")}
          </Typography.Text>
          <Input
            allowClear
            style={{ marginTop: 6, marginBottom: 8 }}
            placeholder={t("user.groupSearchPerms")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {loadingDetail ? (
            <div style={{ textAlign: "center", padding: 16 }}>
              <Spin />
            </div>
          ) : permissions.length === 0 ? (
            <Empty description={t("user.groupCatalogEmpty")} />
          ) : (
            <Checkbox.Group
              style={{
                width: "100%",
                maxHeight: 360,
                overflow: "auto",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
              value={picked}
              disabled={!canManage}
              onChange={(next) => {
                setPicked(
                  applyVisiblePermissionChange(
                    picked,
                    next.map(String),
                    filtered.map((item) => item.code),
                  ),
                );
              }}
            >
              {grouped.length === 0 ? (
                <Empty description={t("common.noResults")} />
              ) : (
                grouped.map((bucket) => (
                  <div key={bucket.resource}>
                    <Typography.Text strong style={{ fontSize: ds.fontSize.bodySm }}>
                      {t(permissionResourceTitleKey(bucket.resource))}
                    </Typography.Text>
                    <Space direction="vertical" size={6} style={{ width: "100%", marginTop: 6 }}>
                      {bucket.items.map((item) => {
                        const hint = locked.has(item.code) ? IMPLIED_LOCK_HINT[item.code] : undefined;
                        return (
                          <div key={item.code}>
                            <Checkbox
                              value={item.code}
                              disabled={locked.has(item.code)}
                              style={{ marginInlineStart: 0, alignItems: "flex-start" }}
                            >
                              <PermissionLabel code={item.code} />
                            </Checkbox>
                            {hint ? (
                              <Typography.Text
                                type="secondary"
                                style={{
                                  display: "block",
                                  marginInlineStart: 24,
                                  fontSize: ds.fontSize.caption,
                                  lineHeight: 1.4,
                                }}
                              >
                                {t(hint)}
                              </Typography.Text>
                            ) : null}
                          </div>
                        );
                      })}
                    </Space>
                  </div>
                ))
              )}
            </Checkbox.Group>
          )}
        </div>
      </Space>
    </Modal>
  );
}
