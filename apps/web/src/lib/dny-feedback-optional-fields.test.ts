import { describe, expect, it } from "vitest";
import { expensePayeeIssue, expenseReadyToApprove } from "@/lib/input-validators";
import { splitServiceFormValues } from "@/lib/service-fields";
import { joinBankDescription, splitBank } from "@/modules/expenses/map-to-ui";

describe("đề nghị thanh toán: STK và ngân hàng không bắt buộc", () => {
  it("chỉ bắt buộc người nhận", () => {
    expect(expensePayeeIssue({ payeeName: "" })).toBe("payee");
    expect(expensePayeeIssue({ payeeName: "Nguyễn A" })).toBeNull();
  });

  it("vẫn duyệt được khi thiếu STK hoặc ngân hàng", () => {
    const noBank = { payeeName: "Nguyễn A", bankAccount: "", bankName: "" };
    const noPayee = { payeeName: " ", bankAccount: "123", bankName: "VCB" };
    expect(expenseReadyToApprove(noBank)).toBe(true);
    expect(expenseReadyToApprove(noPayee)).toBe(false);
  });

  it("nhập thiếu một ô vẫn đọc lại đúng ô", () => {
    expect(joinBankDescription("", "")).toBeUndefined();
    expect(splitBank(joinBankDescription("VCB", "123"))).toEqual({ bankName: "VCB", bankAccount: "123" });
    expect(splitBank(joinBankDescription("", "123"))).toEqual({ bankName: "", bankAccount: "123" });
    expect(splitBank(joinBankDescription("VCB", ""))).toEqual({ bankName: "VCB", bankAccount: "" });
    // backend có thể trim khoảng trắng cuối
    expect(splitBank("VCB ·")).toEqual({ bankName: "VCB", bankAccount: "" });
    expect(splitBank("· 123")).toEqual({ bankName: "", bankAccount: "123" });
  });
});

describe("dịch vụ: cảnh báo giấy phép không bắt buộc", () => {
  const base = { name: "GPP", category: "x", processingDays: 10 };
  it("để trống thì dùng mặc định 2 tháng", () => {
    expect(splitServiceFormValues({ ...base, licenseExpiryWarnMonths: null }, []).core.licenseExpiryWarnMonths).toBe(2);
    expect(splitServiceFormValues({ ...base }, []).core.licenseExpiryWarnMonths).toBe(2);
  });
  it("giữ giá trị khi có nhập", () => {
    expect(splitServiceFormValues({ ...base, licenseExpiryWarnMonths: 5 }, []).core.licenseExpiryWarnMonths).toBe(5);
  });
});
