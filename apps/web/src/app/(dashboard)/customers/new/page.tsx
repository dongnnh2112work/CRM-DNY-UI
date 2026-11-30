"use client";

import { Alert, App, Button, Form, Input, Select, Space } from "antd";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { ExtraFormFields } from "@/components/shared/extra-form-fields";
import { PageHeader } from "@/components/shared/page-header";
import { confirmDiscardIfDirty } from "@/lib/confirm-discard";
import { ds } from "@/lib/design-tokens";
import { collectCustomFields, getCustomerFormExtraFields } from "@/lib/customer-helpers";
import { duplicatePhoneCustomer, trimmedNameIssue, vnPhoneIssue, vnTaxIssue } from "@/lib/input-validators";
import { runExclusive } from "@/lib/save-lock";
import { useCustomers } from "@/lib/customers-store";
import { apiErrorMessage } from "@/lib/http/message";
import { allowMutation, PERMISSION } from "@/lib/rbac";
import { useSession } from "@/lib/session/session-provider";
import { useServices } from "@/lib/services-store";
import { useUsers } from "@/lib/users-store";
import { customersApi } from "@/modules/customers/api";
import { mapApiCustomerToUi, mapUiCustomerToApi } from "@/modules/customers/map-to-ui";
import { useT } from "@/lib/use-t";

export default function NewCustomerPage() {
  const t = useT();
  const router = useRouter();
  const { message, modal } = App.useApp();
  const { addCustomers, customers, fieldDefs } = useCustomers();
  const { users } = useUsers();
  const { services } = useServices();
  const { user: apiUser } = useSession();
  const canCreateCustomer = allowMutation(apiUser, PERMISSION.customerCreate);
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const watchedPhone = Form.useWatch("phone", form);
  const duplicatePhone =
    typeof watchedPhone === "string" ? duplicatePhoneCustomer(watchedPhone, customers) : undefined;
  const extraFields = getCustomerFormExtraFields(fieldDefs);

  if (!canCreateCustomer) {
    return (
      <EmptyState
        description={t("common.noPermission")}
        action={{ label: t("common.back"), href: "/customers" }}
      />
    );
  }

  return (
    <>
      <PageHeader breadcrumbs={[{ title: t("common.customer"), href: "/customers" }, { title: t("common.new") }]} />
      <Form
        form={form}
        layout="vertical"
        scrollToFirstError
        style={{ maxWidth: ds.formPageMaxWidth, padding: 24 }}
        onFinish={async (values) => {
          await runExclusive(savingRef, async () => {
          if (vnPhoneIssue(values.phone)) {
            message.error(t("customer.phoneInvalid"));
            return;
          }
          if (values.taxCode && vnTaxIssue(values.taxCode)) {
            message.error(t("customer.taxInvalid"));
            return;
          }
          setSaving(true);
          try {
            const created = await customersApi.create(
              mapUiCustomerToApi({
                name: values.name,
                phone: values.phone,
                email: values.email,
                company: values.company,
                taxCode: values.taxCode,
                owner: values.owner,
                channel: values.channel,
                customFields: collectCustomFields(values, extraFields),
              }),
            );
            addCustomers([
              {
                ...mapApiCustomerToUi(created),
                address: values.address,
                usedServiceIds: values.usedServiceIds ?? [],
                channel: values.channel,
                customFields: collectCustomFields(values, extraFields),
              },
            ]);
            message.success(t("customer.created"));
            router.push("/customers");
          } catch (err) {
            message.error(apiErrorMessage(err, t("customer.loadFailed")));
          } finally {
            setSaving(false);
          }
          });
        }}
      >
        <Form.Item
          name="name"
          label={t("field.name")}
          rules={[
            {
              validator: async (_, value) => {
                if (trimmedNameIssue(value)) throw new Error(t("common.enterName"));
              },
            },
          ]}
        >
          <Input />
        </Form.Item>
        <Form.Item
          name="phone"
          label={t("field.phone")}
          rules={[
            { required: true, message: t("customer.phoneInvalid") },
            {
              validator: async (_, value) => {
                const issue = vnPhoneIssue(value);
                if (issue) throw new Error(t("customer.phoneInvalid"));
              },
            },
          ]}
        >
          <Input />
        </Form.Item>
        {duplicatePhone ? (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 12 }}
            title={t("customer.phoneDuplicate", { name: duplicatePhone.name || "TEST" })}
          />
        ) : null}
        <Form.Item name="email" label={t("field.email")} rules={[{ type: "email" }]}>
          <Input />
        </Form.Item>
        <Form.Item name="company" label={t("field.company")}>
          <Input />
        </Form.Item>
        <Form.Item
          name="taxCode"
          label={t("field.taxCode")}
          rules={[
            {
              validator: async (_, value) => {
                if (value == null || String(value).trim() === "") return;
                if (vnTaxIssue(value)) throw new Error(t("customer.taxInvalid"));
              },
            },
          ]}
        >
          <Input />
        </Form.Item>
        <Form.Item name="address" label={t("field.address")}>
          <Input.TextArea rows={2} />
        </Form.Item>
        <Form.Item
          name="owner"
          label={t("field.owner")}
          rules={[{ required: true, message: t("customer.ownerRequired") }]}
        >
          <Select options={users.filter((u) => u.status === "active").map((u) => ({ value: u.id, label: u.name }))} />
        </Form.Item>
        <Form.Item name="channel" label={t("common.channel")}>
          <Select
            allowClear
            options={[
              { value: "direct", label: t("channel.direct") },
              { value: "website", label: t("channel.website") },
              { value: "referral", label: t("channel.referral") },
              { value: "ctv", label: t("channel.ctv") },
            ]}
          />
        </Form.Item>
        <Form.Item
          name="usedServiceIds"
          label={t("customer.usedServices")}
          extra={t("customer.usedServicesCreateExtra")}
        >
          <Select
            mode="multiple"
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder={t("customer.selectService")}
            options={services.map((s) => ({ value: s.id, label: s.name }))}
          />
        </Form.Item>
        <ExtraFormFields fields={extraFields} />
        <Space>
          <Button
            onClick={() => confirmDiscardIfDirty(modal, form, () => router.push("/customers"))}
            disabled={saving}
          >
            {t("common.cancel")}
          </Button>
          <Button type="primary" htmlType="submit" loading={saving} disabled={saving}>
            {saving ? t("common.saving") : t("common.createCustomer")}
          </Button>
        </Space>
      </Form>
    </>
  );
}
