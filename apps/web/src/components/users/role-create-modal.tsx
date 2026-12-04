"use client";

import { App, Checkbox, Form, Input, Modal, Space, Tag, Typography } from "antd";
import { useState } from "react";
import { ds } from "@/lib/design-tokens";
import { apiErrorMessage } from "@/lib/http/message";
import { slugifyRoleKey } from "@/lib/types";
import { useT } from "@/lib/use-t";
import {
  identityAdminApi,
  type IdentityPermissionGroup,
  type IdentityRole,
} from "@/modules/identity-admin/api";
import { roleGroupCodes, unwrapIdentityEntity } from "@/modules/identity-admin/map-to-ui";

const CODE_PATTERN = /^[A-Z][A-Z0-9_]*$/;

/**
 * Create a role on the server (`POST /roles`), then attach the chosen permission groups
 * (`PUT /roles/:id/permission-groups`). Visible only to users with `role.manage` (checked by the caller).
 * Caller should remount (`key`) per open so the form starts empty.
 */
export function RoleCreateModal({
  open,
  onClose,
  groups,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  groups: IdentityPermissionGroup[];
  onCreated: (role: IdentityRole) => void;
}) {
  const t = useT();
  const { message } = App.useApp();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [codeTouched, setCodeTouched] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const onNameChange = (value: string) => {
    setName(value);
    if (!codeTouched) setCode(slugifyRoleKey(value).toUpperCase());
  };

  const onSave = async () => {
    const label = name.trim();
    const nextCode = code.trim().toUpperCase();
    if (!label) {
      message.warning(t("user.roleCreateNeedName"));
      return;
    }
    if (!CODE_PATTERN.test(nextCode)) {
      message.warning(t("user.roleCreateBadCode"));
      return;
    }
    setSaving(true);
    try {
      const created = unwrapIdentityEntity<IdentityRole>(
        await identityAdminApi.createRole({ code: nextCode, name: label }),
      );
      if (!created?.id) throw new Error(t("user.roleCreateFailed"));

      let role = created;
      if (picked.length) {
        await identityAdminApi.setRolePermissionGroups(created.id, picked);
        // Same rule as the groups editor: trust GET /roles/:id, not the PUT echo.
        const detail = unwrapIdentityEntity<IdentityRole>(await identityAdminApi.getRole(created.id));
        const confirmed = roleGroupCodes(detail);
        const persisted =
          picked.length === confirmed.length &&
          picked.every((c) => confirmed.some((g) => g.toUpperCase() === c.toUpperCase()));
        if (!persisted) {
          message.error(t("user.roleGroupsNotPersisted"));
        }
        role = { ...created, ...detail, permissionGroupCodes: confirmed };
      }
      onCreated(role);
      message.success(t("user.roleCreated", { label }));
      onClose();
    } catch (err) {
      message.error(apiErrorMessage(err, t("user.roleCreateFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={t("user.addRole")}
      open={open}
      onCancel={onClose}
      onOk={() => void onSave()}
      okText={t("common.add")}
      cancelText={t("common.cancel")}
      confirmLoading={saving}
      destroyOnHidden
      centered
      width={560}
    >
      <Form layout="vertical">
        <Form.Item label={t("common.name")} required>
          <Input
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder={t("user.roleCreateNamePlaceholder")}
          />
        </Form.Item>
        <Form.Item label={t("user.roleCode")} extra={t("user.roleCodeHint")} required>
          <Input
            value={code}
            onChange={(e) => {
              setCodeTouched(true);
              setCode(e.target.value.toUpperCase());
            }}
            placeholder="CUSTOM_ROLE"
          />
        </Form.Item>
        <Form.Item label={t("user.roleCreateGroups")}>
          {groups.length === 0 ? (
            <Typography.Text type="secondary" style={{ fontSize: ds.fontSize.bodySm }}>
              {t("user.roleGroupsEmpty")}
            </Typography.Text>
          ) : (
            <Checkbox.Group
              style={{ width: "100%", display: "flex", flexDirection: "column", gap: 8 }}
              value={picked}
              onChange={(next) => setPicked(next.map(String))}
            >
              {groups.map((group) => (
                <Checkbox key={group.id} value={group.code}>
                  <Space size={6}>
                    <span>{group.name || group.code}</span>
                    <Tag>{group.code}</Tag>
                  </Space>
                </Checkbox>
              ))}
            </Checkbox.Group>
          )}
        </Form.Item>
      </Form>
    </Modal>
  );
}
