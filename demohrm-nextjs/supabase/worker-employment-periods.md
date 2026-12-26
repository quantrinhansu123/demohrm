# Đợt làm việc và KPI sale

Sao lưu dữ liệu trước khi chạy `worker-employment-periods.sql` trong Supabase SQL Editor. Nếu chưa có bảng nhập công, chạy `manual-worker-timesheets.sql` trước. Triển khai ứng dụng sau khi migration hoàn tất.

Nếu trang nhập công báo không có quyền ghi (RLS/GRANT), chạy `worker-timesheet-permissions.sql` trong SQL Editor của đúng Supabase project. File này cấp lại quyền schema và CRUD, đồng thời tạo lại các policy cần thiết; có thể chạy lặp lại an toàn. Xác nhận các cột kết quả cuối đều là `true`.

Migration sao chép công cũ sang đợt tương ứng và giữ bảng cũ để đối chiếu. Dữ liệu các đợt đã bị ghi đè trước đây cần đối chiếu và bổ sung thủ công. Ngày vào làm được nhập công. Ngày nghỉ việc được khóa cho các lần chuyển trạng thái mới theo ngày tại Việt Nam. Ngày suy đoán từ dữ liệu cũ không bị khóa.

Nếu ngày vào và ngày nghỉ cũ bị đảo, migration dùng ngày sớm nhất và muộn nhất để tạo khoảng chuyển đổi, giữ nguyên hồ sơ gốc. Cần đối chiếu các hồ sơ này để xác định ngày làm việc thực tế.

Trong hồ sơ NLĐ, mở **Điều Phối & Công Việc → Đợt làm việc tính công** để thêm hoặc kết thúc một đợt riêng tại công ty khác. Chuyển hồ sơ sang Nghỉ việc sẽ kết thúc mọi đợt đang mở. Xóa hồ sơ sẽ xóa lịch sử công của NLĐ.

KPI sale tính mỗi ngày có giờ làm là một công. Mọi ngày công đều được cộng, không có ngưỡng số công tối thiểu. Lao động chưa có ngày đi làm trong kỳ, kể cả chính thức, tính 0. Dòng nghỉ cũng tính 0. Đợt chính thức đã nghỉ việc tính đến ngày cuối kỳ không được tính KPI, kể cả đã có công; thời vụ và thử việc đã nghỉ vẫn tính theo công. Cột "KPI NLĐ chính thức" đếm số NLĐ chính thức chưa có ngày đi làm nào trong kỳ, theo người phụ trách, mỗi NLĐ một lần. NLĐ chính thức đã có ngày đi làm, ở bất kỳ đợt nào, chỉ tính công ở cột KPI. Người bị tích "Không tính KPI" hoặc chính thức đã nghỉ không tính ở cả hai cột. Cửa sổ chi tiết có cột "Công tính KPI" ghi rõ người chưa có ngày đi làm và lý do khi khác số ngày làm việc; tổng cột này bằng cột KPI. NLĐ bị tích "Không tính KPI" vẫn hiện trong cửa sổ, tính 0, và ban giám đốc hoặc HCNS bỏ tích được ngay tại đó cho mọi đợt của NLĐ. KPI nhập tay vẫn được lưu riêng.

Lưu ý quyền truy cập theo mô hình hiện tại của dự án, khóa `anon` có thể đọc đợt và đọc/ghi bảng công qua Data API, đồng thời gọi hàm mở/kết thúc đợt. Cần rà soát quyền Data API trước khi dùng trên production.
