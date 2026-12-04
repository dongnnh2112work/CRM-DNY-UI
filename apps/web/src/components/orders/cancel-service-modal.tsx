"use client";

import { Alert, App, Checkbox, Form, Input, InputNumber, Modal, Space, Table, Typography } from "antd";
import { useEffect, useMemo, useState } from "react";
import { useExpenses } from "@/lib/expenses-store";
import { formatDisplayDate } from "@/lib/format-date";
import { formatVndDisplay, vndInputProps } from "@/lib/format-vnd";
import { apiErrorMessage } from "@/lib/http/message";
import { planServiceCancel, type InstallmentAdjustment } from "@/lib/order-cancel";
import type { Order, PaymentRecord } from "@/lib/types";
import { useT } from "@/lib/use-t";
import { useVat } from "@/lib/vat-store";
import { ordersApi, type CancelOrderResult } from "@/modules/orders/api";

type FormValues = {
  reason: string;
  refundAmount?: number | null;
  refundPayeeName?: string;
  refundNote?: string;
};

export function CancelServiceModal({
  open,
  order,
  siblings,
  payment,
  onClose,
  onCancelled,
}: {
  open: boolean;
  order: Order;
  siblings: Order[];
  payment: PaymentRecord | undefined;
  onClose: () => void;
  onCancelled: (result: CancelOrderResult) => void | Promise<void>;
}) {
  const t = useT();
  const { message } = App.useApp();
  const [form] = Form.useForm<FormValues>();
  const [saving, setSaving] = useState(false);
  const [adjustSchedule, setAdjustSchedule] = useState(true);
  const { getByOrderId: getExpenses } = useExpenses();
  const { invoices } = useVat();

  const plan = useMemo(() => planServiceCancel(payment, order, siblings), [payment, order, siblings]);
  const pendingExpenses = getExpenses(order.id).filter((e) => e.status === "pending");
  const vatForOrder = invoices.filter((v) => v.orderId === order.id);
  const vatDrafts = vatForOrder.filter((v) => v.status === "draft");
  const vatIssued = vatForOrder.filter((v) => v.status === "issued");

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    form.setFieldsValue({ refundAmount: 0, refundPayeeName: order.customerName || undefined });
  }, [open, form, order.customerName]);

  const close = () => {
    setAdjustSchedule(true);
    onClose();
  };

  const submit = async () => {
    const values = await form.validateFields();
    const refundAmount = Number(values.refundAmount ?? 0) || 0;
    setSaving(true);
    try {
      const result = await ordersApi.cancel(order.id, {
        reason: values.reason.trim(),
        ...(refundAmount > 0
          ? {
              refundAmount,
              refundPayeeName: values.refundPayeeName?.trim() || undefined,
              refundNote: values.refundNote?.trim() || undefined,
            }
          : {}),
        ...(adjustSchedule && plan.adjustments.length > 0
          ? {
              installmentAdjustments: plan.adjustments.map((a) => ({
                paymentId: a.paymentId,
                scheduleLineId: a.scheduleLineId,
                amount: a.to,
              })),
            }
          : {}),
      });
      message.success(t("cancelSvc.done", { number: order.orderNumber }));
      if (result.refundExpenseId) {
        message.info(t("cancelSvc.doneRefund", { amount: formatVndDisplay(refundAmount) }));
      }
      if (result.issuedVatInvoices.length > 0) {
        message.warning(
          t("cancelSvc.issuedVat", {
            numbers: result.issuedVatInvoices.map((v) => v.invoiceNumber).join(", "),
          }),
          8,
        );
      }
      await onCancelled(result);
      close();
    } catch (err) {
      message.error(apiErrorMessage(err, t("cancelSvc.ok")));
    } finally {
      setSaving(false);
    }
  };

  const columns = [
    {
      title: t("cancelSvc.colDue"),
      key: "due",
      render: (_: unknown, row: InstallmentAdjustment) => formatDisplayDate(row.installment.dueDate),
    },
    {
      title: t("cancelSvc.colFrom"),
      key: "from",
      align: "right" as const,
      render: (_: unknown, row: InstallmentAdjustment) => formatVndDisplay(row.from),
    },
    {
      title: t("cancelSvc.colTo"),
      key: "to",
      align: "right" as const,
      render: (_: unknown, row: InstallmentAdjustment) => <strong>{formatVndDisplay(row.to)}</strong>,
    },
  ];

  return (
    <Modal
      open={open}
      title={t("cancelSvc.title", { service: order.serviceName || order.orderNumber })}
      okText={t("cancelSvc.ok")}
      okButtonProps={{ danger: true, loading: saving }}
      cancelText={t("common.close")}
      onOk={() => void submit().catch(() => undefined)}
      onCancel={() => (saving ? undefined : close())}
      destroyOnHidden
      width={640}
    >
      <Space direction="vertical" size="middle" style={{ width: "100%" }}>
        <Alert type="warning" showIcon message={t("cancelSvc.intro", { number: order.orderNumber })} />
        <Form form={form} layout="vertical" requiredMark>
          <Form.Item
            name="reason"
            label={t("cancelSvc.reason")}
            rules={[
              {
                validator: (_, value: string | undefined) =>
                  (value ?? "").trim().length >= 3
                    ? Promise.resolve()
                    : Promise.reject(new Error(t("cancelSvc.reasonRequired"))),
              },
            ]}
          >
            <Input.TextArea rows={2} maxLength={2000} />
          </Form.Item>

          {plan.paidShare > 0 ? (
            <>
              <Typography.Paragraph style={{ marginBottom: 8 }}>
                {t("cancelSvc.paidShare")}: <strong>{formatVndDisplay(plan.paidShare)}</strong>
              </Typography.Paragraph>
              <Form.Item
                name="refundAmount"
                label={t("cancelSvc.refund")}
                extra={t("cancelSvc.refundHelp")}
                rules={[
                  {
                    validator: (_, value: number | null | undefined) =>
                      Number(value ?? 0) <= plan.paidShare
                        ? Promise.resolve()
                        : Promise.reject(new Error(t("cancelSvc.refundTooLarge"))),
                  },
                ]}
              >
                <InputNumber {...vndInputProps} min={0} max={plan.paidShare} style={{ width: "100%" }} />
              </Form.Item>
              <Form.Item noStyle shouldUpdate={(a, b) => a.refundAmount !== b.refundAmount}>
                {({ getFieldValue }) =>
                  Number(getFieldValue("refundAmount") ?? 0) > 0 ? (
                    <>
                      <Form.Item name="refundPayeeName" label={t("cancelSvc.refundPayee")}>
                        <Input maxLength={255} />
                      </Form.Item>
                      <Form.Item name="refundNote" label={t("cancelSvc.refundNote")}>
                        <Input.TextArea rows={2} maxLength={2000} />
                      </Form.Item>
                    </>
                  ) : null
                }
              </Form.Item>
            </>
          ) : null}
        </Form>

        {payment && plan.pendingTotal > 0 ? (
          <div>
            <Typography.Text strong>{t("cancelSvc.schedule")}</Typography.Text>
            <Typography.Paragraph type="secondary" style={{ margin: "4px 0 8px" }}>
              {t("cancelSvc.scheduleSummary", {
                remaining: formatVndDisplay(plan.remainingAfter),
                pending: formatVndDisplay(plan.pendingTotal),
              })}
            </Typography.Paragraph>
            {plan.adjustments.length > 0 ? (
              <>
                <Checkbox checked={adjustSchedule} onChange={(e) => setAdjustSchedule(e.target.checked)}>
                  {t("cancelSvc.scheduleApply")}
                </Checkbox>
                <Table
                  size="small"
                  style={{ marginTop: 8 }}
                  rowKey={(row) => row.installment.id}
                  pagination={false}
                  columns={columns}
                  dataSource={plan.adjustments}
                />
              </>
            ) : (
              <Typography.Text type="secondary">{t("cancelSvc.scheduleOk")}</Typography.Text>
            )}
            {plan.unadjustable > 0 ? (
              <Alert
                style={{ marginTop: 8 }}
                type="info"
                showIcon
                message={t("cancelSvc.scheduleUnadjustable", { amount: formatVndDisplay(plan.unadjustable) })}
              />
            ) : null}
          </div>
        ) : null}

        {pendingExpenses.length > 0 ? (
          <Alert type="info" showIcon message={t("cancelSvc.voidExpenses", { count: pendingExpenses.length })} />
        ) : null}
        {vatDrafts.length > 0 ? (
          <Alert type="info" showIcon message={t("cancelSvc.voidVatDrafts", { count: vatDrafts.length })} />
        ) : null}
        {vatIssued.length > 0 ? (
          <Alert
            type="error"
            showIcon
            message={t("cancelSvc.issuedVat", { numbers: vatIssued.map((v) => v.invoiceNumber).join(", ") })}
          />
        ) : null}
      </Space>
    </Modal>
  );
}
