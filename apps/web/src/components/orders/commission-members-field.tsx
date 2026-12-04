"use client";

import { MinusCircleOutlined, PlusOutlined } from "@ant-design/icons";
import { Button, Form, InputNumber, Select, Space, Typography } from "antd";
import {
  commissionMembersIssue,
  DEFAULT_ROLE_PERCENT,
  type CommissionMembersIssue,
} from "@/lib/commission-members";
import type { MessageKey } from "@/lib/i18n";
import type { CommissionMember } from "@/lib/types";
import { useT } from "@/lib/use-t";

type UserOption = { id: string; name: string };

const ISSUE_KEY: Record<CommissionMembersIssue, MessageKey> = {
  legalRequired: "order.commissionLegalRequired",
  fanpageMaxOne: "order.commissionFanpageMaxOne",
  duplicate: "order.commissionDuplicate",
  percentRange: "order.commissionRange",
  userMissing: "order.commissionUserMissing",
};

export function commissionIssueMessageKey(issue: CommissionMembersIssue): MessageKey {
  return ISSUE_KEY[issue];
}

function userLabel(users: UserOption[], member: Pick<CommissionMember, "userId" | "userName">) {
  return users.find((u) => u.id === member.userId)?.name || member.userName || member.userId;
}

/** Danh sách chỉ đọc: "Fanpage: A 5% · Phụ trách: D 10% · Pháp lý: B 10%, C 8%". */
export function CommissionMembersSummary({
  members,
  users = [],
}: {
  members?: CommissionMember[];
  users?: UserOption[];
}) {
  const t = useT();
  if (!members?.length) return <>—</>;
  const fanpage = members.filter((m) => m.role === "FANPAGE");
  const manager = members.filter((m) => m.role === "MANAGER");
  const legal = members.filter((m) => m.role === "LEGAL");
  const part = (list: CommissionMember[]) =>
    list.map((m) => `${userLabel(users, m)} ${m.percent}%`).join(", ");
  return (
    <Space orientation="vertical" size={0}>
      {fanpage.length ? (
        <span>
          {t("order.commissionFanpage")}: {part(fanpage)}
        </span>
      ) : null}
      {manager.length ? (
        <span>
          {t("order.commissionManager")}: {part(manager)}
        </span>
      ) : null}
      <span>
        {t("order.commissionLegal")}: {part(legal) || "—"}
      </span>
    </Space>
  );
}

/**
 * Trình sửa danh sách người hưởng hoa hồng (controlled, dùng trong Form.Item).
 * Chỉ hiển thị khi người dùng có commission.edit.
 */
function CommissionMembersEditor({
  value,
  onChange,
  users,
}: {
  value?: CommissionMember[];
  onChange?: (next: CommissionMember[]) => void;
  users: UserOption[];
}) {
  const t = useT();
  const list = value ?? [];
  const fanpage = list.find((m) => m.role === "FANPAGE");
  const manager = list.filter((m) => m.role === "MANAGER");
  const legal = list.filter((m) => m.role === "LEGAL");
  const options = users.map((u) => ({ value: u.id, label: u.name }));
  const emitAll = (
    nextFanpage: CommissionMember | undefined,
    nextManager: CommissionMember[],
    nextLegal: CommissionMember[],
  ) => onChange?.([...(nextFanpage ? [nextFanpage] : []), ...nextManager, ...nextLegal]);
  const emit = (nextFanpage: CommissionMember | undefined, nextLegal: CommissionMember[]) =>
    emitAll(nextFanpage, manager, nextLegal);
  const emitManager = (nextManager: CommissionMember[]) => emitAll(fanpage, nextManager, legal);

  const percentInput = (percent: number | undefined, set: (p: number) => void) => (
    <InputNumber
      min={0}
      max={100}
      precision={2}
      addonAfter="%"
      style={{ width: 120 }}
      value={percent}
      onChange={(p) => set(typeof p === "number" ? p : (p as unknown as number))}
    />
  );

  return (
    <Space orientation="vertical" size={8} style={{ width: "100%" }}>
      <Typography.Text type="secondary">{t("order.commissionFanpage")}</Typography.Text>
      <Space.Compact style={{ width: "100%" }}>
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder={t("order.commissionNoFanpage")}
          style={{ flex: 1 }}
          options={options}
          value={fanpage?.userId}
          onChange={(userId?: string) =>
            emit(
              userId
                ? { userId, role: "FANPAGE", percent: fanpage?.percent ?? DEFAULT_ROLE_PERCENT.FANPAGE }
                : undefined,
              legal,
            )
          }
        />
        {fanpage
          ? percentInput(fanpage.percent, (p) => emit({ ...fanpage, percent: p }, legal))
          : null}
      </Space.Compact>

      <Typography.Text type="secondary">{t("order.commissionManager")}</Typography.Text>
      {manager.map((m, index) => (
        <Space.Compact key={`${index}-${m.userId}`} style={{ width: "100%" }}>
          <Select
            showSearch
            optionFilterProp="label"
            style={{ flex: 1 }}
            options={options}
            value={m.userId || undefined}
            onChange={(userId: string) =>
              emitManager(manager.map((row, i) => (i === index ? { ...row, userId, userName: undefined } : row)))
            }
          />
          {percentInput(m.percent, (p) =>
            emitManager(manager.map((row, i) => (i === index ? { ...row, percent: p } : row))),
          )}
          <Button
            icon={<MinusCircleOutlined />}
            onClick={() => emitManager(manager.filter((_, i) => i !== index))}
          />
        </Space.Compact>
      ))}
      <Button
        type="dashed"
        icon={<PlusOutlined />}
        block
        onClick={() =>
          emitManager([...manager, { userId: "", role: "MANAGER", percent: DEFAULT_ROLE_PERCENT.MANAGER }])
        }
      >
        {t("order.commissionAddManager")}
      </Button>

      <Typography.Text type="secondary">{t("order.commissionLegal")}</Typography.Text>
      {legal.map((m, index) => (
        <Space.Compact key={`${index}-${m.userId}`} style={{ width: "100%" }}>
          <Select
            showSearch
            optionFilterProp="label"
            style={{ flex: 1 }}
            options={options}
            value={m.userId || undefined}
            onChange={(userId: string) =>
              emit(
                fanpage,
                legal.map((row, i) => (i === index ? { ...row, userId, userName: undefined } : row)),
              )
            }
          />
          {percentInput(m.percent, (p) =>
            emit(
              fanpage,
              legal.map((row, i) => (i === index ? { ...row, percent: p } : row)),
            ),
          )}
          <Button
            icon={<MinusCircleOutlined />}
            disabled={legal.length <= 1}
            onClick={() => emit(fanpage, legal.filter((_, i) => i !== index))}
          />
        </Space.Compact>
      ))}
      <Button
        type="dashed"
        icon={<PlusOutlined />}
        block
        onClick={() =>
          emit(fanpage, [...legal, { userId: "", role: "LEGAL", percent: DEFAULT_ROLE_PERCENT.LEGAL }])
        }
      >
        {t("order.commissionAddLegal")}
      </Button>
    </Space>
  );
}

/**
 * Mục "Chia hoa hồng" trên form đơn.
 * - Có commission.edit: sửa được (Form.Item name="commissionMembers").
 * - Không có: chỉ đọc danh sách hiện có, hoặc ghi chú mặc định khi tạo đơn.
 */
export function CommissionMembersField({
  canEdit,
  users,
  readOnlyMembers,
}: {
  canEdit: boolean;
  users: UserOption[];
  /** Danh sách hiện có của đơn (form sửa). Trống = form tạo. */
  readOnlyMembers?: CommissionMember[];
}) {
  const t = useT();
  if (!canEdit) {
    return (
      <Form.Item label={t("order.commissionSplit")} extra={t("order.commissionSplitExtra")}>
        {readOnlyMembers?.length ? (
          <CommissionMembersSummary members={readOnlyMembers} users={users} />
        ) : (
          <Typography.Text type="secondary">{t("order.commissionDefaultNote")}</Typography.Text>
        )}
      </Form.Item>
    );
  }
  return (
    <Form.Item
      name="commissionMembers"
      label={t("order.commissionSplit")}
      extra={t("order.commissionSplitExtra")}
      rules={[
        {
          validator: async (_, value: CommissionMember[] | undefined) => {
            const issue = commissionMembersIssue(value);
            if (issue) throw new Error(t(ISSUE_KEY[issue]));
          },
        },
      ]}
    >
      <CommissionMembersEditor users={users} />
    </Form.Item>
  );
}
