# Cột tùy chỉnh (Khách hàng · Dịch vụ) — lưu thật trên backend

Ngày: 2026-11-29  
Trạng thái: **chờ BE chốt** — FE chưa sửa code.  
Liên quan: [`BE_REQUEST_2026-11-20_order_mentions.md`](./BE_REQUEST_2026-11-20_order_mentions.md) (không đụng phần này) · [`api/config.md`](./api/config.md) · [`api/customers.md`](./api/customers.md) · [`api/services.md`](./api/services.md)

---

## 1. Vấn đề

Trang **Khách hàng** và **Dịch vụ** cho phép thêm cột mới ("Quản lý cột" → nhập tên, chọn kiểu, Thêm). Hiện chỉ có giao diện, chưa đồng bộ thật:

| Thành phần | Đang lưu ở đâu | Hệ quả |
|------------|----------------|--------|
| Định nghĩa cột (tên, kiểu, thứ tự, ẩn/hiện) — Khách hàng | `localStorage` key `dny-crm-customer-fields` | Máy khác / người khác không thấy cột. Xóa cache = mất cấu hình |
| Định nghĩa cột (tên, kiểu, thứ tự, ẩn/hiện) — Dịch vụ | `localStorage` key `dny-crm-service-fields` | Như trên |
| Giá trị cột tùy chỉnh — Dịch vụ | `customFields` trên `POST/PATCH /services` (Swagger có `customFields`) | Giá trị gửi được, nhưng máy khác không biết cột đó tên gì để hiển thị |
| Giá trị cột tùy chỉnh — Khách hàng | Swagger `CreateCustomerDto` **không có** `customFields`. FE gộp `remote.customFields` + `local.customFields` (`load-api-data.ts` ~dòng 149) | Chưa chắc BE lưu; phần local có thể mất khi sang máy khác |

**Kết luận:** cấu hình cột và (với Khách hàng) giá trị cột chưa thực sự lưu trên backend.

---

## 2. Yêu cầu backend

### 2.1 Lưu định nghĩa cột bằng API config có sẵn (không tạo endpoint mới)

Dùng đúng pattern đang dùng cho `crm.orderStages`, `crm.customerStatusCatalog`, `crm.pagePermissions`:

| Key | `valueJson` đề xuất |
|-----|---------------------|
| `crm.customerFields` | `{ fields: FieldDefinition[] }` |
| `crm.serviceFields` | `{ fields: FieldDefinition[] }` |

`FieldDefinition` (FE đang dùng, giữ nguyên để không đổi UI):

```ts
{
  key: string;                 // snake_case, duy nhất trong danh sách
  label: string;               // tên hiển thị
  type: "text" | "number" | "date" | "select" | "checkbox";
  required: boolean;
  order: number;
  visible: boolean;
  options?: string[];          // chỉ khi type = select (nếu sau này có)
}
```

- `GET /config/:key` và `PATCH /config/:key` body `{ valueJson }` — đã có.
- **Quyền ghi:** BE chốt quyền nào được sửa cột (đề xuất: người có `customer.update` / `service.update` hoặc quyền cấu hình hiện có). FE chỉ gọi khi user đã có quyền.
- **Seed:** nếu key chưa có, trả về `{ fields: [] }` hoặc 404 rõ ràng. FE sẽ dùng cột hệ thống mặc định khi chưa có cấu hình.

### 2.2 Khách hàng: thêm `customFields`

Thêm vào `CreateCustomerDto`, `UpdateCustomerDto`, và response `GET /customers`, `GET /customers/:id`:

```ts
customFields?: Record<string, unknown>;   // key khớp crm.customerFields[].key
```

Quy ước giống Dịch vụ (đã có):

- Không trả key không có trong định nghĩa cột (hoặc trả nguyên văn — BE chọn, FE chỉ hiển thị key đang bật).
- Giá trị kiểu `number` / `checkbox` lưu đúng kiểu.

### 2.3 Dịch vụ

Không đổi contract: `customFields` đã có trên `CreateServiceDto`. Chỉ cần đảm bảo response trả `customFields` đầy đủ để FE hiển thị cột đúng trên máy khác (sau khi định nghĩa cột đọc từ config ở 2.1).

### 2.4 Không làm

- Không tạo bảng/endpoint `/custom-fields` riêng nếu config đủ.
- Không tạo cột tùy chỉnh cho Đơn hàng, Thanh toán, VAT trong đợt này (các tab đó hiện không có tính năng thêm cột).

---

## 3. FE sẽ làm (sau khi BE xong)

1. Đọc `crm.customerFields` / `crm.serviceFields` từ config khi load (qua `load-api-data` như các config khác).
2. "Lưu" trong Quản lý cột → `PATCH /config/crm.customerFields` (hoặc `crm.serviceFields`). Bỏ ghi `localStorage` cho hai key `dny-crm-*-fields`.
3. Form tạo/sửa khách hàng gửi `customFields` theo định nghĩa đang bật.
4. Bỏ logic gộp `local.customFields` trong `load-api-data.ts` sau khi BE trả `customFields` của khách hàng.
5. Migration một lần: nếu `localStorage` còn cấu hình cũ và config trên BE trống, FE đẩy lên 1 lần rồi xóa key local.

---

## 4. Câu hỏi cần anh/BE chốt

| # | Câu hỏi | Đề xuất mặc định |
|---|---------|------------------|
| 1 | Ai được sửa định nghĩa cột? | Người có quyền sửa khách hàng / dịch vụ tương ứng |
| 2 | Xóa cột có xóa giá trị đã nhập trên bản ghi không? | Không xóa dữ liệu; chỉ ẩn cột và bỏ khỏi form. Giá trị còn trong `customFields` |
| 3 | Có cần `select` với danh sách `options` ngay không? | Không — để phase sau |
| 4 | Giới hạn số cột tùy chỉnh? | Ví dụ tối đa 20 mỗi bảng (BE/FE thống nhất) |

---

## 5. Acceptance

**Backend**

- [ ] `PATCH /config/crm.customerFields` và `crm.serviceFields` lưu thật, `GET` đọc lại đúng sau reload
- [ ] `CreateCustomerDto` / `UpdateCustomerDto` nhận `customFields`; `GET /customers` trả lại đúng
- [ ] Dịch vụ: `GET /services` trả `customFields` đầy đủ
- [ ] Quyền ghi config cột được kiểm tra đúng

**Frontend**

- [x] Thêm/ẩn/xóa cột → lưu lên config (`persistAndVerifyConfig`), không còn `localStorage` cho `dny-crm-*-fields`
- [ ] Đăng nhập máy khác → thấy cùng danh sách cột *(cần test với phiên thật)*
- [x] Tạo/sửa khách hàng → gửi `customFields` (update chỉ gửi key đổi, key bị xóa gửi `null`)
- [x] Không còn merge `local.customFields` cho khách hàng

**FE đã làm (2026-11-29)**

- Cấu hình **dùng chung cả công ty**: chỉ user có `customer.fields.manage` / `service.fields.manage` mới thêm/xóa/ẩn-hiện cột; người khác chỉ xem (drawer read-only).
- Lưu thất bại (403 / BE nhận 200 nhưng không giữ) → drawer giữ nguyên, báo lỗi.
- Migrate một lần: server chưa có config + user có quyền quản lý + máy có cột tự thêm cũ → đẩy lên server. Mọi trường hợp khác → **xóa key local cũ** (không giữ lại).
- Chặn tên cột trùng trường hệ thống / `industry` / `licenseExpiryWarnMonths`.

**Câu hỏi còn mở cho BE**

1. `UpdateCustomerDto.customFields` có nhận `{ key: null }` để xóa **một** key không? (FE đang gửi như vậy khi user xóa giá trị.)
2. `GET /customers` và `PATCH /customers/:id` có trả `customFields` trong response không? (FE đọc `customFields`, thiếu thì coi như `{}`.)
3. `GET /auth/me.permissions` có chứa `customer.fields.manage` / `service.fields.manage` cho admin không?

---

## 6. Tóm tắt endpoint

| Việc | Endpoint | Mới? |
|------|----------|------|
| Lưu/đọc định nghĩa cột Khách hàng | `GET/PATCH /config/crm.customerFields` | Không (config có sẵn) |
| Lưu/đọc định nghĩa cột Dịch vụ | `GET/PATCH /config/crm.serviceFields` | Không |
| Giá trị cột Khách hàng | `customFields` trên `/customers` | Không endpoint mới — thêm field |
| Giá trị cột Dịch vụ | `customFields` trên `/services` | Đã có |

**Tổng endpoint mới: 0.**
