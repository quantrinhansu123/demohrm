# Cập nhật nhập công và KPI

Chạy `merge-amo.sql` và `worker-timesheet-controls.sql` trong Supabase SQL Editor sau migration đợt làm việc hiện có. Không cần thêm key. Hai file xử lý độc lập, chạy gộp AMO trước hoặc sau đều được.

- AMO giữ ID 7, Amo - Khai quang ID 11 được chuyển liên kết và ngừng sử dụng. Script xác minh tên duy nhất trước khi thay đổi. Các khóa ngoại được chuyển theo metadata, công đã lưu giữ nguyên period ID. Xung đột dữ liệu hủy toàn bộ giao dịch.
- Truy vấn `select distinct created_at from trangway.amo_merge_audit order by created_at desc` để lấy lần gộp. Có thể khôi phục bằng `select trangway.rollback_amo_merge('<created_at>')`. Nhật ký chỉ cho quản trị DB truy cập.
- Nhân sự nhập cũ ở Toyotaki được đánh dấu `staff_profile_id` dựa trên công ty, mã số nhập cũ 23–48 và tên trùng đúng một nhân sự. Kiểm tra kết quả bằng `select id, code, full_name, staff_profile_id from trangway.workers where staff_profile_id is not null`. Bỏ đánh dấu bằng cách đặt trường này về null nếu đối chiếu sai. Không xóa dữ liệu.
- Quyền người tư vấn dựa vào `recruiter_id`, không dựa vào người tạo tài khoản. Nhân viên tư vấn không được đổi người tư vấn/người phụ trách. Quyền điều hành hiện có được giữ.
- Ban giám đốc và HCNS được chọn "Không tính KPI" với bất kỳ số công nào, và chọn tính lại. Chỉ ban giám đốc được đánh dấu đã nghỉ và đổi loại đợt sang chính thức/thử việc/thời vụ. Thử việc tính theo ngày có giờ làm. Bỏ KPI áp dụng cho đợt, đến khi chọn tính lại. CSDL đã chạy bản cũ của `worker-timesheet-controls.sql` cần chạy thêm `kpi-exclude-any-workdays.sql` để bỏ giới hạn dưới 5 công.
- Đợt đã nghỉ vẫn hiện nếu thời gian làm việc giao với kỳ công, kể cả chưa có công được lưu. Công đã lưu ngoài thời gian đợt vẫn được giữ để đối chiếu. Nhập công toàn kỳ không bị khóa bởi ngày vào/nghỉ. Giữ cách gọi kỳ lương đã chốt, tháng 12 là 26/11–25/12.
- Xóa nhân viên ở màn KPI chỉ ẩn KPI của tháng chọn, bao gồm KPI tự động. Nhập KPI mới sẽ khôi phục, không xóa tài khoản nhân sự.

Kiểm thử SQL trên PostgreSQL WASM bằng `PGLITE_MODULE=<đường dẫn module @electric-sql/pglite> node tests/sql/timesheet-controls.cjs`. Chạy unit test bằng `npx tsx --test tests/unit/sales-kpi.test.ts`.
