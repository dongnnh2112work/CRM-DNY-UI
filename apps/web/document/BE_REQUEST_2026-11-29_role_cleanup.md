# BE request — Dọn role hệ thống (giữ 3 role)

**Ngày:** 2026-11-29
**Trạng thái:** Chờ BE
**Liên quan:** `BE_REQUEST_2026-11-29_custom_columns.md`, `api/identity-admin.md`, `BACKEND_GAPS.md`

---

## 1. Quyết định (từ FE/PO)

Chỉ giữ **3 role**:

| Role mới (UI) | Code BE | Ghi chú |
|---------------|---------|---------|
| Siêu quản trị | `SUPER_ADMIN` | giữ |
| Quản trị | `ADMIN` | giữ |
| User (Nhân viên) | `SALES` | giữ — FE gọi là "user" |

Bỏ:

| Role | Code BE | User đang giữ role này chuyển về |
|------|---------|----------------------------------|
| Kế toán | `ACCOUNTING` | `SALES` |
| CTV | `COLLABORATOR` | `SALES` |

**Mục đích:** gọn danh sách role. Không phải tính năng mới.

---

## 2. Rủi ro cần BE xác nhận

1. **CTV → SALES là leo quyền.** `COLLABORATOR` là cộng tác viên bên ngoài (`collab.portal`). Gán sang `SALES` (`crm.full`, `lead.full`) cho họ quyền nội bộ. Nếu PO vẫn chọn, BE cần ghi nhận rõ trong migration và báo lại danh sách user bị ảnh hưởng.
2. **Kế toán → SALES mất quyền tài chính.** `ACCOUNTING` có `finance.full`. Sau khi chuyển, user kế toán không còn thu chi, VAT. Nếu cần giữ quyền này thì phải giữ role `ACCOUNTING` (xem mục 6).
3. **Không có API xóa role.** Swagger chỉ có `POST /roles`, `GET /roles/{id}`, `PATCH /roles/{id}`, `PUT /roles/{id}/permission-groups`. Không có `DELETE`.

---

## 3. Đề xuất cách làm

Đây là dọn dẹp một lần, không cần endpoint mới. Đề xuất BE làm **migration/script một lần** thay vì thêm `DELETE /roles/{id}`:

1. Với mỗi user có `ACCOUNTING` hoặc `COLLABORATOR`: thay role bằng `SALES`, giữ nguyên trạng thái `ACTIVE`/`PENDING_APPROVAL`.
2. Xóa các dòng nối role `ACCOUNTING`, `COLLABORATOR` với nhóm quyền (`role_permission_groups`).
3. Xóa bản ghi role `ACCOUNTING`, `COLLABORATOR`.
4. Chạy trong một transaction. Trả về danh sách user đã đổi role để PO đối chiếu.
5. Session đang đăng nhập của user bị đổi role: lần gọi `/auth/me` tiếp theo phải trả quyền mới.

Nếu sau này cần xóa role tự tạo từ UI, khi đó mới đề xuất `DELETE /roles/{id}` (chặn role gốc, chặn nếu còn user, xem `BACKEND_GAPS.md`).

---

## 4. Ràng buộc

- **Không được xóa** `SUPER_ADMIN`, `ADMIN`, `SALES`. Nếu có request sai thì trả **409** với mã `ROLE_BUILTIN_PROTECTED`.
- Migration phải **idempotent**: chạy lại không lỗi, không đổi user đã là `SALES`.
- Không tự gán role khác ngoài `SALES`. Không gán `ADMIN` cho ai.

---

## 5. Kiểm tra sau khi BE xong

- [ ] `GET /roles` không còn `ACCOUNTING`, `COLLABORATOR`.
- [ ] User trước đây là kế toán / CTV → `GET /users` trả `roleCodes: ["SALES"]`.
- [ ] `/auth/me` của user đó trả permission của `SALES`, không còn `finance.*`, `collab.*`.
- [ ] `SUPER_ADMIN`, `ADMIN`, `SALES` còn nguyên, nhóm quyền không đổi.
- [ ] Chạy migration lần 2 không thay đổi gì.

---

## 6. Việc FE sẽ làm sau khi BE xong

- Bỏ `ACCOUNTING`, `COLLABORATOR` khỏi `BUILT_IN_ROLES` (`lib/types.ts`) và map (`modules/identity-admin/map-to-ui.ts`).
- Bỏ hai lựa chọn này khỏi màn duyệt user chờ (`users/pending/page.tsx`).
- Xóa mục `accountant`, `ctv_role` trong `crm.pagePermissions` khi lưu lại matrix.
- Giữ nhãn i18n để không vỡ dữ liệu cũ.

**Chưa làm.** FE sẽ không sửa cho tới khi BE báo đã chạy migration, để tránh UI lệch dữ liệu.

---

## 7. Câu hỏi cho BE

1. Có muốn làm bằng migration một lần (đề xuất) hay endpoint `DELETE /roles/{id}`?
2. CTV → SALES có được chấp nhận không, hay cần giữ `COLLABORATOR` cho đến khi có role riêng cho CTV?
3. Có danh sách user hiện đang giữ `ACCOUNTING` / `COLLABORATOR` để PO đối chiếu trước khi chạy không?
