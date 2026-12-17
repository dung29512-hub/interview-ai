# Nguồn tham khảo của kho tri thức phỏng vấn

Các câu hỏi trong `questions.json` được **biên soạn lại bằng lời văn riêng** theo các chủ đề phổ biến
trong những nguồn dưới đây (không sao chép nguyên văn). Mỗi câu ghi rõ nguồn chủ đề ở trường `source`.

| Nguồn | Dùng cho |
|---|---|
| Khảo sát kinh nghiệm phỏng vấn ngành CNTT (12 phản hồi hợp lệ, 11/2026) | Câu hỏi HR, tình huống thực tế, kỳ vọng nhà tuyển dụng |
| GitHub: yangshun/tech-interview-handbook – phần behavioral | Câu hỏi hành vi (HR, Manager), phương pháp STAR |
| GitHub: sudheerj/reactjs-interview-questions | React |
| GitHub: sudheerj/javascript-interview-questions | JavaScript |
| GitHub: h5bp/Front-end-Developer-Interview-Questions | HTML/CSS, frontend chung |
| GitHub: arialdomartini/Back-End-Developer-Interview-Questions | Backend, API, cơ sở dữ liệu, bảo mật |
| GitHub: bregman-arie/devops-exercises | DevOps, Docker, CI/CD, Linux, mạng |
| ISTQB Foundation Level (khái niệm) | Kiểm thử phần mềm |
| Android Developers – tài liệu chính thức (khái niệm) | Android |
| Blog tuyển dụng IT Việt Nam (ITviec, TopDev, Viblo) | Câu hỏi thường gặp tại doanh nghiệp Việt Nam |

## Bổ sung thêm câu hỏi

Tạo file CSV theo mẫu `import_template.csv` rồi chạy (trong thư mục backend):

```bash
python import_questions.py knowledge/import_template.csv
```

Mỗi câu nên có `key_points` (ý chính của đáp án chuẩn): agent dùng chúng làm **đáp án tham chiếu khi chấm**,
giúp điểm số có căn cứ thay vì cảm tính.
