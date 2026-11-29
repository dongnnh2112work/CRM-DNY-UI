# Đề xuất — Comment + @tag trên đơn hàng (nhận thông báo)

Ngày: 2026-11-20  
Mục tiêu: Trong mỗi đơn, user có thể **gửi ghi chú / comment** và **tag tài khoản khác** để họ nhận inbox.  
Nguyên tắc: **tối thiểu API mới** — tái dùng Notes + Notifications đã live; backend tự emit notif (không có `POST /notifications`).

Liên quan:

- Inbox: [`api/notifications.md`](./api/notifications.md) · emit: [`FRONTEND_HANDOFF_NOTIFICATIONS.md`](./FRONTEND_HANDOFF_NOTIFICATIONS.md)
- Notes (đã live, chủ yếu CUSTOMER/LEAD): [`api/crm-extras.md`](./api/crm-extras.md)
- Đơn: [`api/orders.md`](./api/orders.md)

---

## 1. Hiện trạng hệ thống

| Thành phần | Trạng thái | Ghi chú |
|------------|------------|---------|
| Trang `/orders/:id` | Có | Tab: Thu chi · Hồ sơ · Giấy phép. Field `notes` trên đơn = **1 chuỗi ghi chú tĩnh**, không phải hội thoại |
| Inbox `GET/POST read /notifications` | Live | BE tự insert; FE không tạo notif |
| Notif đang emit | 3 loại | `task_assigned`, `expense_pending`, `expense_reviewed` |
| `POST/GET/PATCH/DELETE /notes` | Live | `subjectType` Swagger: `CUSTOMER` (example). Doc FE: `CUSTOMER` \| `LEAD`. **Chưa có ORDER** |
| `GET/POST/DELETE /customers/:id/followers` | Live | Chỉ **customer**, không gắn order |
| `POST/GET /activities` | Live | Log sự kiện CRM, không phải chat/@mention |
| FE module notes | **Chưa có** | Không gọi `/notes` |

Kết luận: không cần module “comments” hay “mentions” riêng. Mở rộng **Notes trên ORDER** + **1 loại notif mới** là đủ.

---

## 2. Bảng UI (FE)

Vị trí: trang chi tiết đơn `/orders/:id` — **tab mới** (gợi ý tên: **Trao đổi** / **Ghi chú**), cạnh Thu chi / Hồ sơ / Giấy phép.

### 2.1 Layout tab

| # | Khối UI | Hành vi |
|---|---------|---------|
| 1 | Danh sách ghi chú (timeline mới → cũ) | Mỗi dòng: avatar/tên người gửi · thời gian · nội dung · chip user được tag |
| 2 | Ô soạn thảo | Textarea nội dung. Hỗ trợ chèn `@Tên` bằng Select/mention (danh sách user ACTIVE) |
| 3 | Chips “được tag” | Hiển thị `mentionedUserIds` đã chọn; có thể bỏ chip trước khi gửi |
| 4 | Nút Gửi | `POST /notes` → append dòng vào list → `refreshInbox` (để actor thấy nếu BE lỡ gửi; thường không) |
| 5 | Empty | “Chưa có trao đổi trên đơn này” |
| 6 | Quyền | User có `order.view` (trong scope đơn) mới thấy tab. Gửi cần `order.update` **hoặc** quyền notes tương đương BE chốt |

### 2.2 Luồng người dùng

```
Mở đơn → tab Trao đổi
  → GET /notes?subjectType=ORDER&subjectId={orderId}
  → Soạn nội dung + chọn 1..N user tag
  → Gửi
  → User bị tag: chuông có order_mentioned, bấm → /orders/{id} (tab trao đổi nếu FE hỗ trợ ?tab=notes)
```

### 2.3 Không làm trong UI (tránh phình scope)

- Không thay field `order.notes` cũ (vẫn dùng cho ghi chú nội bộ ngắn trên form sửa đơn).
- Không build chat realtime / websocket.
- Không tag cả tổ chức / role — chỉ user cụ thể.
- Không tạo màn hình “followers đơn” riêng ở phase 1 (xem mục 4 tùy chọn).

### 2.4 Wireframe ngắn

```
┌─────────────────────────────────────────────┐
│ Đơn DH-001 · …                              │
│ [Thu chi] [Hồ sơ] [Giấy phép] [Trao đổi]    │
├─────────────────────────────────────────────┤
│  ○ Ivan · 10:02                             │
│    Nhờ hỗ trợ giấy phép @Mai                │
│    Tag: Mai                                 │
│  ○ Mai · 10:05                              │
│    Đã nhận, xử lý trong ngày                │
│                                             │
│  ┌─────────────────────────────────────┐    │
│  │ Nội dung…  @Mai  @An                │    │
│  └─────────────────────────────────────┘    │
│  Tag: [Mai ×] [An ×]              [Gửi]     │
└─────────────────────────────────────────────┘
```

---

## 3. Backend cần điều chỉnh (tối thiểu)

### 3.1 Không tạo API mới nào nếu mở rộng được Notes

**Không cần:**

| API | Lý do bỏ |
|-----|----------|
| `POST /notifications` | Vẫn cấm FE tạo notif; BE emit sau commit note |
| `POST /orders/:id/comments` | Trùng Notes |
| `POST /mentions` | Tag gắn trên note body |
| `GET /orders/:id/mentions` | List notes là đủ |
| Followers trên order (phase 1) | Tag từng lần gửi đã đủ nhận notif |

### 3.2 Mở rộng Notes (bắt buộc)

**Giữ path hiện có:**

| Method | Path | Thay đổi |
|--------|------|----------|
| POST | `/notes` | Cho `subjectType: "ORDER"` (+ giữ CUSTOMER/LEAD) |
| GET | `/notes?subjectType=ORDER&subjectId=` | List theo đơn |
| PATCH / DELETE | `/notes/:id` | Giữ; chỉ author hoặc `order.update` (BE chốt) |

**Body create đề xuất:**

```ts
{
  subjectType: "ORDER";       // mới
  subjectId: string;          // orderId
  content: string;            // bắt buộc, max ~2000–5000
  mentionedUserIds?: string[]; // optional; mỗi id = 1 recipient notif
}
```

**Response note đề xuất (thêm field, không phá client cũ):**

```ts
{
  id: string;
  subjectType: "ORDER" | "CUSTOMER" | "LEAD";
  subjectId: string;
  content: string;
  authorUserId: string;
  authorName?: string;          // hydrate nếu BE đã làm pattern *Name
  mentionedUserIds: string[];
  mentionedUserNames?: string[]; // optional
  createdAt: string;
  updatedAt: string;
}
```

**Quyền (quan trọng — hiện Notes reuse `customer.*`):**

| Hành động | Đề xuất |
|-----------|---------|
| List / create note trên ORDER | User phải `order.view` **và** đơn nằm trong scope (OWN/ALL như orders) |
| Không dùng `customer.update` cho ORDER | Tránh staff order không sửa được customer vẫn comment được đơn |

### 3.3 Emit notification (bắt buộc)

Sau `POST /notes` **201** với `subjectType=ORDER` và `mentionedUserIds` không rỗng:

| | |
|--|--|
| `type` | `order_mentioned` |
| Người nhận | từng id trong `mentionedUserIds` |
| Bỏ qua | actor (tự tag mình); user không ACTIVE; id không tồn tại; user **không** có quyền xem đơn đó |
| `sourceType` / `sourceId` | `order` / `orderId` |
| `href` | `/orders/{orderId}` (hoặc `/orders/{orderId}?tab=notes`) |
| `dedupeKey` | `order_mentioned:{noteId}:{recipientUserId}` — **một lần mỗi note×user**, không spam theo ngày |
| Title / body | BE viết tiếng Việt, ví dụ: title `Được nhắc trên đơn {orderNumber}` · body rút gọn `content` |

**Giữ rule cũ:** không `POST /notifications` từ FE. Insert sau commit note; fail notif không rollback note.

### 3.4 Inbox FE sau khi BE xong

- Map thêm type `order_mentioned` (hiện type lạ FE fallback `task_assigned` nhưng vẫn hiện title/body).
- Sau gửi note: `GET /notes` lại + `refreshInbox`.
- Chuông bấm `href` → trang đơn.

---

## 4. Tùy chọn (chỉ khi product yêu cầu thêm)

| Ý tưởng | API | Khi nào cần |
|---------|-----|-------------|
| Theo dõi đơn (watcher) nhận mọi comment không cần tag | `GET/POST/DELETE /orders/:id/followers` (copy pattern customer) | Muốn “subscribe” dài hạn |
| Sửa/xóa mention khi PATCH note | Re-emit hoặc thu hồi notif | Ít dùng; phase 1 có thể **không** đổi notif khi sửa |
| Parse `@Name` thuần text không gửi `mentionedUserIds` | Không khuyến nghị | Dễ sai tên trùng; FE nên gửi UUID rõ |

**Khuyến nghị phase 1:** chỉ Notes + `mentionedUserIds` + emit `order_mentioned`. Bỏ followers đơn.

---

## 5. Acceptance (checklist chung)

### Backend

- [ ] `POST /notes` nhận `subjectType=ORDER` + `mentionedUserIds`
- [ ] `GET /notes?subjectType=ORDER&subjectId=` trả đúng notes của đơn (scope order.view)
- [ ] Mỗi mention → 1 row inbox `order_mentioned` cho recipient (trừ actor / inactive / không xem được đơn)
- [ ] Không thêm `POST /notifications`
- [ ] CUSTOMER/LEAD notes cũ không vỡ

### Frontend (sau khi BE live)

- [ ] Tab Trao đổi trên `/orders/:id`
- [ ] List + soạn + chọn tag user ACTIVE
- [ ] Gửi xong thấy note; user bị tag thấy chuông → mở đúng đơn
- [ ] Không tạo id local `n-…`

---

## 6. Ước lượng API chạm (tóm tắt cho BE)

| Việc | Path mới? | Thay đổi |
|------|-----------|----------|
| Notes hỗ trợ ORDER + mentions | **Không** | Mở rộng DTO + policy + query |
| Notif `order_mentioned` | **Không** | Emit hook sau create note |
| List/read inbox | Không | Giữ nguyên |

**Tổng endpoint mới bắt buộc: 0.** Chỉ mở rộng contract Notes + 1 event emit.
