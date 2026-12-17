# Thực nghiệm đánh giá hệ thống

Hai script dưới đây chạy **trực tiếp các node của hội đồng** (không qua web), cần API key trong `backend/.env`.
Kết quả lưu ở `experiments/results/*.md` (bảng để đưa vào báo cáo) và `*.json` (dữ liệu gốc).

| Script | Trả lời câu hỏi | Lệnh (trong thư mục `backend`) | Lượt gọi LLM (ước tính) |
|---|---|---|---|
| `consistency.py` | Chấm lại cùng một biên bản nhiều lần có ổn định không? Kết luận có khớp nhãn buổi mẫu không? | `python experiments/consistency.py --runs 5` | ~3 buổi × 5 lần × 12 |
| `single_vs_multi.py` | Hội đồng 3 agent có hỏi tốt hơn 1 agent làm tất cả không? | `python experiments/single_vs_multi.py --cvs 4` | ~4 CV × 70 |

Gợi ý khi dùng bản Gemini miễn phí: chạy `--runs 3 --only fe-lotus-pass` hoặc `--cvs 2` trước, tránh lỗi 429.

Khi trình bày: nêu rõ **giới hạn** in ở cuối mỗi bảng (ít mẫu, ứng viên mô phỏng, nhãn do người soạn).
Không nên khẳng định hệ thống "chính xác", chỉ nói "ổn định ở mức …, khớp nhãn … trên bộ mẫu".
