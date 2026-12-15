# Cài đặt nhập công

1. Chạy `manual-worker-timesheets.sql` trong Supabase SQL Editor của project đang dùng.
2. Deploy bản code mới hoặc khởi động lại Next.js.

Chức năng dùng cấu hình `SUPABASE_URL` và `SUPABASE_ANON_KEY` hiện có. Không cần chạy SQL xác thực phiên hoặc thêm khóa.

API kiểm tra phiên và vai trò khi sửa công. Theo cách cấp quyền của các bảng cũ, `anon` có quyền truy cập trực tiếp bảng qua Data API.
