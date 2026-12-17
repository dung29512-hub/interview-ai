# Thay đổi trong bản cập nhật

## Sửa lỗi logic chấm điểm
| # | Vấn đề cũ | Cách sửa | File |
|---|---|---|---|
| 1 | Admin sửa ngưỡng/trọng số/điểm liệt thì buổi đang chờ kết quả bị chấm theo luật mới | Chốt bộ luật vào state khi tạo buổi (`freeze_rules`), báo cáo lưu `rules_snapshot` | `graph.py` |
| 2 | Vòng 1 hội đồng: người sau thấy phiếu người trước, dễ "ăn theo" | 3 agent chấm song song, độc lập; chỉ tranh luận khi bất đồng, tranh luận phải dẫn chứng biên bản | `graph.py` (`council`) |
| 3 | Câu hỏi sâu bị tính thành câu riêng, trừ điểm hai lần | Câu chính + hỏi sâu = 1 mục điểm (`answer_items`) | `graph.py` |
| 4 | Khi phân xử, LLM quyết định Đạt/Không đạt | LLM chỉ cho điểm trong [lần 1, lần 2]; code kết luận; điểm liệt chỉ xác nhận khi có ở cả hai lần chấm | `graph.py` (`moderation`) |
| 5 | Trích dẫn căn cứ chấm không được kiểm tra | `evidence_in_answer`: sai thì chấm lại 1 lần, vẫn sai thì gắn cờ trong báo cáo | `graph.py`, `Report.jsx` |
| 6 | CV/JD đưa thẳng vào prompt, có thể bị chèn lệnh | Bọc thẻ dữ liệu cho CV, JD, ghi chú công ty, câu trả lời (`wrap`), không thoát thẻ được | `graph.py`, `cv_analysis.py` |
| 7 | Giám khảo lần 2 bắt buộc cùng model | Tuỳ chọn `EXAMINER_PROVIDER` / `EXAMINER_MODEL` trong `.env` | `config.py`, `llm.py` |

## Chức năng mới
- **Xác nhận dữ liệu CV** (bắt buộc trước khi phỏng vấn): sửa họ tên, cấp độ, kỹ năng + minh chứng, dự án, ngoại ngữ, chứng chỉ.
  Lưu bản AI gốc (`ai_original`) và danh sách trường đã sửa (`edited_fields`). API: `PUT /api/cvs/{id}/analysis`.
- **Lộ trình cải thiện** (`/improve`, API `GET /api/improvement`, logic `backend/improvement.py`):
  theo dõi 9 tiêu chí và từng năng lực qua các buổi, phân loại yếu / tiến bộ / giảm / yếu lặp lại bằng luật cố định,
  mức sẵn sàng so với ngưỡng đạt, câu luyện tập từ kho tri thức, câu trả lời gợi ý của lần trước.
- **Đã bỏ** chức năng "Luyện tập trọng tâm" và nút "Phỏng vấn thử" ở Thư viện JD (theo danh sách chức năng đã chốt).

## Kiểm thử và thực nghiệm
- `tests/test_fixes.py` (7 nhóm), `tests/test_improvement.py` (3 nhóm); `test_logic.py`, `test_content.py` vẫn chạy được.
- `experiments/consistency.py`, `experiments/single_vs_multi.py` (cần API key) – xem `experiments/README.md`.

## Lưu ý khi cập nhật
- Không cần thêm cột CSDL. Không bắt buộc xoá `checkpoints.db`: buổi cũ chưa có bộ luật chốt sẽ dùng cấu hình hiện tại.
- CV đã tải trước bản này ở trạng thái **chưa xác nhận**: mở trang Hồ sơ CV hoặc bước 1 khi tạo buổi để xác nhận.
- Bảng mới `auth_tokens` tự tạo; cột `users.email_verified` tự thêm khi khởi động (tài khoản cũ coi như đã xác minh).

## Bổ sung (lần 2)
- **Chạy code ứng viên trong sandbox** (`sandbox.py`): Docker cô lập (không mạng, chỉ đọc, giới hạn RAM/CPU/tiến trình/thời gian).
  Test do AI sinh được kiểm chứng bằng lời giải mẫu; 2 test ví dụ (nút Chạy thử) + test ẩn; điểm = 60% test + 40% chất lượng.
  Báo cáo hiện từng test đạt / không đạt và cách tính điểm. Kiểm thử: `tests/test_sandbox.py`.
- **Xác minh email** (bắt buộc trước khi phỏng vấn, cấu hình được) và **quên mật khẩu** qua email (`account.py`,
  trang `/forgot-password`, `/reset-password`, `/verify-email`, banner nhắc xác minh, admin xác minh thủ công).
  Kiểm thử: `tests/test_account.py` (cần venv).

## Bổ sung (lần 3)
- **Ghi âm có đếm ngược** + nút **"Trả lời xong"**; hết giờ khi đang ghi thì tự nhận dạng phần đã nói rồi nộp
  (trước đây bị mất câu trả lời và chấm 1 điểm). Bấm Gửi khi đang ghi thì kết thúc ghi âm trước. Bài code: lời nói vào ô giải thích.
- **Lọc từ đệm** khi đếm từ; agent chấm được dặn bỏ qua từ đệm / lỗi nhận dạng.
- **Bộ lọc câu hỏi**: kiểm tra bằng code + AI kiểm duyệt → sinh lại → câu trong kho (buổi tiếng Anh dùng bộ câu tiếng Anh).
- **Giám sát gian lận**: toàn màn hình, phát hiện rời tab / chuyển cửa sổ / thoát toàn màn hình, chặn dán; cảnh cáo 3 lần,
  lần 4 kết thúc buổi + thông báo + email; mục "Tính trung thực" trong báo cáo; bảng `integrity_events` (tự tạo).
- **GitHub**: lấy link (kể cả link ẩn trong PDF), ô GitHub ở bước xác nhận CV, đọc repo công khai để kiểm chứng kỹ năng,
  hội đồng hỏi về repo. Biến `GITHUB_TOKEN` (tuỳ chọn).
- Kiểm thử: `tests/test_guard.py`.

## Bổ sung (lần 4)
- **Chế độ Luyện tập / Phỏng vấn thật** (cột `interviews.mode`, tự thêm khi khởi động): luyện tập có gợi ý (tối đa 8 điểm),
  nhận xét ngay, rời tab chỉ nhắc nhở, kết quả có ngay và không gửi email.
- **Cấp Intern**: lời trấn an của HR, +60 giây mỗi câu (`LEVELS.intern.extra_seconds`).
- **Câu hỏi GitHub theo cấp độ**: Intern hỏi mở, Fresher hỏi lý do chọn công nghệ, Junior đào sâu.
- **Admin bật "Bắt buộc có GitHub" theo cấp độ** (mặc định tắt).

## Trang chủ chung và menu theo nghiệp vụ
- Trang giới thiệu là trang chủ (`/`) cho mọi tác nhân: khách, người dùng, quản trị viên.
- Thanh menu chung: menu thả xuống "Chức năng" gom nghiệp vụ theo use-case (người dùng UC02–UC06, quản trị viên UC07–UC12; khách xem được cả hai để tham quan), menu tài khoản (hồ sơ, tổng quan/quản trị, đăng xuất), chuông thông báo.
- Trang tổng quan của người dùng chuyển sang `/tong-quan`. Thanh bên trang quản trị gom theo UC07–UC12.
- Dữ liệu mẫu: `python seed_demo.py` (xem README). Thư viện JD có 10 công ty.
- Bỏ chức năng đánh giá trải nghiệm (khối Đánh giá ở trang chủ, form đánh giá, mục duyệt đánh giá của admin, API và bảng `reviews`; bảng cũ tự xoá khi khởi động).
- Thư viện JD: bỏ nhãn ngôn ngữ thừa ("· tiếng Việt", "Tiếng Việt"/"English").

## Giám sát webcam, thay hội đồng trên web, khối loại công ty
- Sửa lỗi trang Tổng quan thống kê trên SQL Server (SQL Server không hỗ trợ `IS 0`; đổi sang so sánh `= 0`).
- Phòng phỏng vấn bắt buộc bật camera (không còn nút tắt camera). Trước khi vào phòng có bảng kiểm tra: camera, khuôn mặt, toàn màn hình, nhiều màn hình.
- Giám sát khuôn mặt trên trình duyệt bằng MediaPipe Face Detector (`hooks/useProctor.js`, hình không gửi đi đâu):
  rời khung hình ≥ 5 giây, có người khác ≥ 3 giây, nhìn ra ngoài màn hình ≥ 6 giây, tắt camera = 1 lần vi phạm (cảnh cáo như rời tab).
  Chặn sao chép nội dung và chuột phải; ghi nhận khi máy dùng nhiều màn hình. Không tải được bộ nhận diện thì chỉ kiểm tra camera bị che.
- Trang web không thể liệt kê phần mềm đang chạy trên máy; việc chuyển sang phần mềm khác được phát hiện qua mất tiêu điểm cửa sổ (`window_blur`).
- Quản trị > Quản lý nội dung > Hội đồng phỏng vấn: đổi tên, chức danh, giọng nam/nữ, tải ảnh và clip (nghe, nói, ghi chép) cho từng thành viên.
  Tệp lưu ở `backend/storage/agent_media/`.
- Trang chủ: khối "Mỗi loại công ty, một kiểu phỏng vấn" dạng tab tương tác (biểu tượng, điều hội đồng chú ý, trọng số chấm, câu hỏi ví dụ).
