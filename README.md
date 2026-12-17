# InterviewAI – Hệ thống đa tác tử AI mô phỏng hội đồng phỏng vấn ngành CNTT

Người dùng tải CV (PDF), chọn vị trí. Ba agent **HR – Tech Lead – Manager** lần lượt phỏng vấn
(chat hoặc giọng nói, giao diện kiểu Google Meet, avatar nhép miệng theo giọng).
Sau đó ba agent **họp hội đồng**: lần lượt nhận xét, chấm điểm theo tiêu chí, bỏ phiếu,
ra kết luận **Đạt / Không đạt**. Ứng viên nhận báo cáo: điểm mạnh, điểm yếu, câu trả lời gợi ý.
Lịch sử và biểu đồ tiến bộ được lưu trong MySQL.

## Công nghệ

| Phần | Công nghệ |
|---|---|
| Backend | Python, FastAPI |
| Điều phối đa tác tử | LangGraph (StateGraph, interrupt, checkpointer) |
| LLM | Gemini API (mặc định), có thể đổi OpenAI hoặc Ollama trong `.env` |
| Kho tri thức (RAG) | ChromaDB + `knowledge/questions.json` (81 câu, ý chính đáp án, nguồn) |
| Cơ sở dữ liệu | MySQL hoặc SQL Server (SQLAlchemy), hoặc SQLite để chạy nhanh |
| Giọng nói | Whisper (faster-whisper) cho nhận dạng, Edge-TTS cho đọc |
| Frontend | React (Vite), React Router, Recharts |

## Cấu trúc

```
interview-ai/
├── backend/
│   ├── main.py          # API FastAPI
│   ├── graph.py         # LangGraph: ask -> listen -> ... -> council
│   ├── agents.py        # 3 agent, tiêu chí chấm, vị trí + JD mẫu
│   ├── rag.py           # ChromaDB tìm câu hỏi thực tế liên quan
│   ├── questions.json   # ngân hàng câu hỏi (thay bằng dữ liệu khảo sát của bạn)
│   ├── voice.py         # Whisper (STT) + Edge-TTS (TTS)
│   ├── db.py            # bảng users, interviews, messages, scores
│   ├── auth.py          # đăng ký / đăng nhập
│   └── config.py, llm.py
├── frontend/src/
│   ├── pages/           # Login, NewInterview, InterviewRoom, Report, History
│   ├── components/      # AgentAvatar (SVG nhép miệng), Webcam
│   └── hooks/           # useSpeaker (TTS + nhép miệng), useRecorder (ghi âm)
└── CV_mau.pdf           # CV mẫu để chạy thử
```

## Cài đặt (Windows)

Cần có: **Python 3.11 hoặc 3.12**, **Node.js LTS**, **SQL Server** (Express) + **SSMS**,
**ODBC Driver 17 for SQL Server** (thường đã cài kèm SQL Server). Không cần Docker.

### 1. Tạo database
Mở SSMS, kết nối `localhost\SQLEXPRESS` (Windows Authentication), New Query và chạy:
```sql
CREATE DATABASE interview_ai;
```
Các bảng sẽ tự tạo khi chạy backend lần đầu. Tiếng Việt lưu bằng NVARCHAR nên không lỗi font.
Nếu instance không phải `SQLEXPRESS` hoặc dùng ODBC Driver 18, sửa dòng `DATABASE_URL` trong `.env`.

### 2. Backend
```bash
cd backend
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
```
Mở `.env`, dán **GOOGLE_API_KEY** (lấy ở aistudio.google.com).
Muốn chạy nhanh không cần SQL Server: đổi `DATABASE_URL=sqlite:///./interview.db`.

Chạy thử bộ não trong terminal (không cần web):
```bash
python graph.py
```
Chạy API:
```bash
uvicorn main:app --reload
```
Tài liệu API: http://localhost:8000/docs

### 3. Frontend (mở terminal thứ hai)
```bash
cd frontend
npm install
npm run dev
```
Mở http://localhost:5173, đăng ký tài khoản, tải `CV_mau.pdf` và bắt đầu.

## Dữ liệu mẫu và tài khoản thử

Sau khi backend chạy được một lần (đã tự tạo bảng), mở terminal ở thư mục `backend` (bật venv) và chạy:
```bash
python seed_demo.py
```
Lệnh tạo 12 tài khoản, 15 CV, 26 buổi phỏng vấn có báo cáo đầy đủ, 10 thông báo chung, ngày tháng rải trong 3 tháng gần nhất.
Không gọi AI, không cần API key. Chạy lại lệnh sẽ xoá dữ liệu mẫu cũ rồi tạo lại; `python seed_demo.py --remove` để xoá hẳn.

| Tác nhân | Tên đăng nhập | Mật khẩu |
|---|---|---|
| Quản trị viên | `admin` | `Admin@123` |
| Người dùng (10 buổi, điểm tiến bộ dần) | `ledung` | `User@123` |
| Người dùng khác | `minhanh`, `baongoc`, `quanghuy`, `thuha`, `ducthang`, `quocbao`, `khanhlinh`, `haiyen` | `User@123` |

`thanhtam` bị khoá, `tuananh` chưa xác minh email (để demo chức năng quản lý người dùng).

## Gửi email kết quả

Trong `.env`: điền `SMTP_USER` (Gmail của bạn) và `SMTP_PASSWORD` là **Mật khẩu ứng dụng** của Google
(Tài khoản Google → Bảo mật → bật Xác minh 2 bước → Mật khẩu ứng dụng). Không dùng mật khẩu Gmail thường.
Chưa cấu hình thì email được lưu thành file HTML trong `backend/outbox/`, mở bằng trình duyệt để xem.

## Chạy code ứng viên trong sandbox (bài code)

Tech Lead ra bài code dạng **viết một hàm**. Với Python và JavaScript, hệ thống sinh 6-8 test, **kiểm chứng test bằng
lời giải mẫu** (test nào lời giải mẫu không qua thì bỏ, vì AI có thể tính sai đáp án), cần ít nhất 3 test hợp lệ.
2 test công khai làm ví dụ (nút **Chạy thử**, tối đa 15 lần), còn lại là test ẩn dùng khi nộp bài.
Điểm bài code = **60% tỉ lệ test đạt (máy đo)** + **40% chất lượng code và giải thích (Tech Lead nhận xét)**.
Ngôn ngữ khác (Java, Kotlin, Bash...) hoặc khi tắt sandbox: Tech Lead đọc và nhận xét code, báo cáo ghi rõ.

Code **không bao giờ chạy trong tiến trình backend**. Cài **Docker Desktop**, rồi chạy một lần:
```bash
docker pull python:3.12-alpine
docker pull node:20-alpine
```
Mỗi lần chạy là một container mới, bị xoá ngay: không có mạng (`--network none`), hệ thống file chỉ đọc,
256 MB RAM, 1 CPU, tối đa 64 tiến trình, bỏ mọi quyền (`--cap-drop ALL`), chạy bằng user `nobody`, giới hạn thời gian
(2 giây mỗi test, `SANDBOX_TIMEOUT` cho cả lần chạy). Code và test truyền qua stdin, không mount thư mục của máy chủ.
`SANDBOX_MODE=auto` (mặc định) tự dùng Docker nếu đang chạy, không có thì tắt chạy code.
`SANDBOX_MODE=local` (mặc định trong `.env.example`, không cần Docker): chạy code bằng tiến trình con có giới hạn thời gian, không cô lập, chỉ dùng khi demo trên máy cá nhân.

## Xác minh email và quên mật khẩu

- Đăng ký xong, hệ thống gửi **đường dẫn xác minh email** (hiệu lực 24 giờ). Phải xác minh mới được phỏng vấn
  vì kết quả gửi qua email (`REQUIRE_EMAIL_VERIFICATION=0` để tắt khi demo nhanh). Đổi email thì phải xác minh lại.
- **Quên mật khẩu** ở trang đăng nhập: nhập tên đăng nhập hoặc email, nhận đường dẫn đặt mật khẩu mới
  (hiệu lực 30 phút, dùng một lần, tối đa 3 email/giờ/tài khoản). Đặt lại xong thì mọi thiết bị bị đăng xuất.
- An toàn: mã ngẫu nhiên 256 bit, CSDL chỉ lưu mã băm SHA-256; dùng một mã thì mọi mã cùng loại khác hết hiệu lực;
  trang quên mật khẩu luôn trả cùng một câu nên không dò được email nào có tài khoản.
- Chưa cấu hình SMTP: email được lưu thành file trong `backend/outbox/`, mở file để bấm đường dẫn.
- Admin có thể **xác minh thủ công** trong trang Quản trị → Người dùng (khi người dùng không nhận được email).
- CSDL cũ: khi khởi động, backend tự thêm cột `users.email_verified` và coi các tài khoản cũ là đã xác minh.

## Trả lời bằng giọng nói
Bật mic thì ô của bạn hiện **"Đang ghi âm · còn mm:ss"** (đếm ngược theo thời gian của câu) và nút **"✓ Trả lời xong"**.
Bấm "Trả lời xong" (hoặc tắt mic) để gửi. Quên bấm thì **hết giờ hệ thống tự dừng ghi, nhận dạng phần đã nói rồi mới nộp**
(không mất câu trả lời). Từ đệm (ờ, à, ừm…) không được tính vào số từ khi xét "trả lời quá ngắn" và được bỏ qua khi chấm nội dung.

## Bộ lọc câu hỏi
Mỗi câu hỏi do AI sinh phải qua **kiểm tra bằng code** (độ dài, một câu hỏi, chủ đề cấm như tuổi / hôn nhân / tôn giáo,
đúng ngôn ngữ buổi, không trùng câu đã hỏi) và **AI kiểm duyệt** riêng (liên quan vị trí, đúng phạm vi người hỏi,
chuyên nghiệp, một ý). Không đạt thì sinh lại (tối đa 2 lần, kèm lý do), vẫn không đạt thì **dùng câu trong kho tri thức**.
Báo cáo lưu số câu bị loại / thay thế (`question_filter`).

## Giám sát gian lận
Vào phòng là bật **toàn màn hình**. Rời tab, chuyển cửa sổ hoặc thoát toàn màn hình (từ 2 giây) là **một lần vi phạm**:
hiện cảnh cáo ngay; được **cảnh cáo 3 lần**, **lần thứ 4 kết thúc buổi**, kết luận Không đạt, gửi thông báo và email.
Dán nội dung vào ô trả lời bị chặn (bài code cho dán đoạn ≤ 30 ký tự) và được ghi nhận. Báo cáo có mục
"Tính trung thực" liệt kê từng sự kiện kèm câu hỏi đang trả lời. Hệ thống không phân tích khuôn mặt / ánh mắt qua webcam.

## GitHub (khuyến khích, không bắt buộc)
Hệ thống lấy link GitHub trong CV (cả link gắn dưới chữ trong PDF); ứng viên sửa / bổ sung ở bước xác nhận CV.
Khi xác nhận, hệ thống đọc **repo công khai** qua GitHub API (bỏ repo fork và repo không có commit của ứng viên), lấy ngôn ngữ,
mô tả, README để **kiểm chứng kỹ năng** ("GitHub: tên-repo"). Tech Lead / Manager có thể hỏi về chính repo đó.
**Không chấm điểm theo số sao / số repo**, không có GitHub không bị trừ điểm. README được bọc thẻ dữ liệu khi đưa vào prompt.

## Hai chế độ: Luyện tập và Phỏng vấn thật
| | Luyện tập | Phỏng vấn thật |
|---|---|---|
| Nút **Gợi ý** khi bí | Có, mỗi câu 1 lần; câu đã xem gợi ý **tối đa 8 điểm** (luật code) | Không |
| Nhận xét | Ngay sau mỗi câu | Trong báo cáo, gửi qua email theo giờ hẹn |
| Rời tab / thoát toàn màn hình | Chỉ nhắc nhở, không bắt toàn màn hình | Cảnh cáo 3 lần, lần 4 kết thúc buổi |
| Kết quả | Có ngay khi chấm xong, không gửi email | Gửi email theo giờ hẹn |
Cách chấm điểm (hội đồng + giám khảo độc lập) giống nhau ở hai chế độ; lịch sử và Lộ trình gắn nhãn "Luyện tập".

**Cấp Intern** (thường lo lắng nhất): HR trấn an ở lời mở đầu ("câu nào chưa biết cứ nói cách em sẽ tìm hiểu"),
thêm 60 giây mỗi câu, câu hỏi về GitHub chỉ hỏi mở (em làm phần nào, học được gì). Fresher hỏi lý do chọn công nghệ,
Junior mới đào sâu cấu trúc và đánh đổi kỹ thuật. Admin bật "Bắt buộc có GitHub" cho từng cấp độ trong
Cấu hình chấm điểm (mặc định tắt: GitHub chỉ khuyến khích).

## Mẹo khi demo

- Để demo nhanh, đặt `INTERVIEW_MINUTES=5`, `MIN_Q_PER_AGENT=1`, `MAX_Q_PER_AGENT=2` và `RESULT_DELAY_MINUTES=1` trong `.env`.
- Nếu đã chạy bản cũ trước đó, **xoá các bảng cũ** (hoặc file `interview.db`) và file `checkpoints.db` để hệ thống tạo lại bảng mới.
- Lần đầu dùng micro, Whisper sẽ tải model (khoảng 500 MB với `small`). Máy yếu thì dùng `WHISPER_MODEL=base`.
- Lần đầu chạy, ChromaDB tải model embedding (khoảng 80 MB). Không có mạng thì đặt `USE_CHROMA=0`.
- Edge-TTS cần Internet. Mất mạng thì tắt loa trong phòng, phỏng vấn bằng chat vẫn chạy.
- Gặp lỗi 429 (hết lượt Gemini miễn phí): chờ 1 phút rồi bấm **Thử lại** trong phòng. Nên chuẩn bị sẵn key dự phòng.
- Quay sẵn video demo để phòng sự cố mạng khi bảo vệ.

## Logic ra quyết định (để trình bày trước hội đồng)

Chi tiết và câu trả lời cho các câu hỏi thường gặp khi bảo vệ: **`docs/HOI_DAP_BAO_VE.md`**.

Luồng LangGraph: `ask → listen → evaluate → (ask | council → moderation)`.

1. **Phân tích CV trước phỏng vấn:** nhận diện kỹ năng, phát hiện kỹ năng thiếu minh chứng, gợi ý vị trí và cấp độ,
   so khớp CV–JD (% phù hợp tính bằng code, kỹ năng còn thiếu).
2. **Kho tri thức (RAG), không fine-tune:** 81 câu hỏi có ý chính đáp án chuẩn và nguồn (`backend/knowledge/`),
   lọc theo vị trí và cấp độ; dùng cả khi hỏi lẫn khi chấm. Bổ sung bằng `python import_questions.py file.csv`.
3. **Nhịp như phỏng vấn thật:** hội đồng chào → ứng viên bật mic chào lại → giới thiệu bản thân → HR, Tech Lead, Manager lần lượt hỏi
   → ứng viên hỏi ngược → HR trả lời, cảm ơn, hẹn gửi kết quả qua email. Số câu của mỗi người **co giãn theo thời gian**
   (thời lượng mục tiêu `INTERVIEW_MINUTES`, chia theo trọng số; tối thiểu `MIN_Q_PER_AGENT`, tối đa `MAX_Q_PER_AGENT` câu chính).
   **Hỏi:** bám khung năng lực, không trùng chủ đề, **độ khó thích ứng** theo câu trả lời trước;
   Tech Lead có thể ra **bài code**. Ứng viên có thể **bỏ qua** (1 điểm) và có **giới hạn thời gian**.
4. **Chấm từng câu + luật hỏi sâu** (quyết định bằng code, tối đa 1 câu hỏi sâu mỗi câu chính).
5. **Chấm lần 1 – hội đồng:** chấm tiêu chí, công thức điểm có trọng số theo loại hình công ty, tranh luận khi bất đồng,
   3 điều kiện (ngưỡng theo cấp độ, điểm liệt, ≥ 2/3 phiếu).
6. **Chấm lần 2 – giám khảo độc lập** (không thấy điểm lần 1). Lệch ≤ 1 điểm và cùng kết luận → lấy trung bình;
   ngược lại → **giám khảo trưởng phân xử**, điểm cuối nằm giữa hai lần chấm.
7. **Công bố như tuyển dụng thật:** HR hẹn gửi kết quả; phần chấm chạy nền; đến giờ hẹn gửi email kèm link báo cáo.
8. **Ghi âm:** giọng ứng viên (Opus ~24 kbps) và giọng agent (MP3, tạo một lần) được lưu, nghe lại trong báo cáo;
   tự xoá sau `AUDIO_RETENTION_DAYS` ngày.
9. **Bảo vệ:** kiểm tra file PDF, giới hạn buổi/ngày, phiên đăng nhập hết hạn, cách ly dữ liệu giữa tài khoản,
   chống prompt injection.

10. **Chốt luật theo buổi:** ngưỡng, trọng số, điểm liệt được lưu vào buổi lúc tạo; admin sửa cấu hình chỉ áp dụng buổi mới.
11. **Chấm độc lập rồi mới tranh luận**, **gộp câu hỏi sâu** vào câu chính, **kết luận khi phân xử do code**,
    **kiểm chứng trích dẫn** căn cứ chấm, **bọc thẻ** mọi dữ liệu người dùng (CV, JD, câu trả lời).
12. **Xác nhận dữ liệu CV:** ứng viên xem lại và sửa thông tin AI trích từ CV trước khi phỏng vấn.
13. **Lộ trình cải thiện** (`/improve`): theo dõi năng lực qua các buổi, năng lực còn yếu, đề xuất cải thiện kèm câu luyện tập.

Kiểm thử logic không cần API key (trong thư mục backend):
`python tests/test_logic.py`, `python tests/test_fixes.py`, `python tests/test_improvement.py`, `python tests/test_sandbox.py`,
`python tests/test_guard.py` (bộ lọc câu hỏi, từ đệm, GitHub, luật giám sát),
`python tests/test_account.py` (cần venv đã cài thư viện).
Thực nghiệm có số liệu (cần API key): xem `experiments/README.md`.

## Lưu ý

- Trạng thái buổi phỏng vấn được lưu vào `checkpoints.db` (LangGraph SqliteSaver), nên khởi động lại
  backend vẫn tiếp tục được buổi đang dở. Kết quả, điểm và lịch sử lưu trong MySQL/SQL Server.
- Hội đồng gồm 3 nhân vật ảo do AI tạo (video Kling / PixVerse): Trần Thị Mai (HR), Daniel Carter (Tech Lead),
  Emily Watson (Manager). Video và ảnh nằm ở `frontend/public/avatars/`.

## Video nhân vật

Mỗi thành viên có các clip trong `frontend/public/avatars/`:

| Clip | Khi nào phát |
|---|---|
| `<key>-idle.mp4` | Đang nghe ứng viên (mặc định) |
| `<key>-talk.mp4` | Đang đọc câu hỏi (giọng Edge-TTS phát cùng lúc) |
| `<key>-think.mp4` | Đang chấm / chuẩn bị câu tiếp theo (hiện có cho HR và Manager; thiếu thì dùng idle) |

Clip gốc 5 giây được xử lý bằng FFmpeg: cắt bỏ watermark, cùng khung hình 16:10 (640×400), bỏ âm thanh,
nối "tiến – lùi" thành vòng lặp 10 giây để lặp không bị giật, nén H.264 (~50–220 KB mỗi clip).
Lệnh mẫu (thay khung cắt cho từng video):

```bash
ffmpeg -i goc.mp4 -filter_complex "[0:v]trim=0:5,setpts=PTS-STARTPTS,crop=896:560:192:40,scale=640:400,split[a][b];[b]reverse[r];[a][r]concat=n=2:v=1[out]" -map "[out]" -an -c:v libx264 -preset veryfast -crf 27 -pix_fmt yuv420p -movflags +faststart hr-idle.mp4
```

Tắt video (chỉ dùng ảnh): đặt `USE_AGENT_VIDEO = false` trong `frontend/src/constants.js`.

## Hướng phát triển

Avatar video nhép môi realtime, phân tích biểu cảm và ánh mắt qua webcam, chế độ nhà tuyển dụng
sàng lọc ứng viên, chuyển checkpoint LangGraph từ SQLite sang MySQL/PostgreSQL khi chạy nhiều máy chủ,
chạy test cho Java/Kotlin, giới hạn số lần thử đăng nhập sai.

## Câu hỏi đa dạng và ngoại ngữ
- Mỗi agent có 6 loại câu hỏi (`QUESTION_TYPES`). Câu chính chọn một loại chưa dùng, hợp với phần giới thiệu, CV, JD và đặc điểm công ty.
- Ở bước thiết lập có ô tùy chọn "Tên công ty" và "Đặc điểm / yêu cầu riêng".
- Hỗ trợ 2 ngôn ngữ, do loại công ty quyết định: công ty Việt Nam phỏng vấn tiếng Việt, công ty nước ngoài phỏng vấn tiếng Anh. Với công ty Việt Nam loại outsource, hoặc JD/CV có TOEIC/IELTS, HR hỏi 1 câu bằng tiếng Anh. Trả lời sai ngôn ngữ ở câu này được tối đa 3 điểm.
- Báo cáo, luật xét và email kết quả viết theo ngôn ngữ phỏng vấn: công ty nước ngoài nhận bản tiếng Anh.
- Phân tích CV trích thêm ngoại ngữ và chứng chỉ.
- Sau khi đổi code, xoá `checkpoints.db` (trạng thái cũ thiếu trường `company_notes`).

## Các trang của hệ thống
| Trang | Đường dẫn | Chức năng |
|---|---|---|
| Trang giới thiệu | `/` (chưa đăng nhập), `/gioi-thieu` | Giới thiệu quy trình, hội đồng, luật chấm, hỏi đáp |
| Đăng ký / đăng nhập | `/login`, `/login?mode=register` | Tài khoản có email (nhận kết quả), mật khẩu băm PBKDF2 |
| Trang chủ | `/` | Thống kê, buổi đang dở hoặc chờ kết quả, năng lực yếu, công ty gợi ý theo CV |
| Hồ sơ CV | `/cvs` | Tải lên, **xác nhận / sửa thông tin AI trích từ CV**, đổi tên, xoá, xem phân tích; CV mẫu tốt/cần sửa có chú thích; dùng CV mẫu để phỏng vấn thử |
| Thư viện JD | `/companies` | 6 công ty mẫu (4 Việt Nam, 2 nước ngoài, tên tự đặt), lọc theo vùng/loại hình/vị trí; xem JD, văn hoá, yêu cầu riêng của từng công ty |
| Phỏng vấn mẫu | `/showcase` | 3 buổi mẫu phát như video (nhân vật nói, phụ đề, nhận xét từng câu) và thành tích của bạn (buổi ≥ 8 điểm) |
| Phỏng vấn mới | `/new` | Chọn CV, vị trí, cấp độ, công ty, JD rồi vào phòng |
| Phòng phỏng vấn | `/interview/:id` | Kiểu Google Meet |
| Báo cáo | `/report/:id` | Mở khi kết quả được gửi email |
| Lịch sử | `/history` | Biểu đồ tiến bộ |
| Lộ trình cải thiện | `/improve` | 9 tiêu chí và năng lực qua các buổi, năng lực yếu lặp lại, đề xuất cải thiện và câu luyện tập |

Dữ liệu thư viện nằm trong `backend/knowledge/companies.json`, `sample_cvs.json`, `showcase.json`. Muốn thêm công ty hoặc buổi mẫu thì sửa các file này; `library.validate()` kiểm tra dữ liệu khớp danh mục. Bảng `interviews` có thêm cột `company_name`: xoá CSDL cũ (hoặc thêm cột) trước khi chạy.

Tên hiển thị của hệ thống là **Interview Lab**: đổi `BRAND` trong `frontend/src/constants.js` và `APP_NAME` trong `.env` của backend nếu muốn đặt tên khác.

## Trang Quản trị (web động)
Mọi nội dung đều sửa được trên giao diện tại `/admin`, không cần sửa code hay khởi động lại máy chủ.

| Mục | Sửa được gì |
|---|---|
| Tổng quan | Thống kê người dùng, số buổi, tỉ lệ đạt, điểm trung bình, biểu đồ 14 ngày, theo vị trí |
| Người dùng | Tìm kiếm, cấp hoặc bỏ quyền quản trị, khoá hoặc mở khoá, đặt lại mật khẩu (sinh mật khẩu tạm) |
| Buổi phỏng vấn | Xem mọi buổi (cả điểm chưa công bố), mở báo cáo, xoá |
| Cấu hình chấm điểm | Thời lượng, số câu mỗi người, thời gian trả lời, thời gian gửi email, điểm liệt, độ lệch hai lần chấm, ngưỡng đạt và độ khó từng cấp độ, tên, trọng tâm và trọng số từng loại công ty |
| Công ty và JD | Thêm, sửa, nhân bản, xoá công ty và các vị trí tuyển |
| CV mẫu | Nội dung CV và chú thích |
| Buổi phỏng vấn mẫu | Lời thoại, nhận xét, kết luận |
| Kho câu hỏi | Câu hỏi, ý chính đáp án, cấp độ, vị trí, nguồn (RAG dùng ngay) |
| Thương hiệu và trang giới thiệu | Tên hệ thống, logo, 4 màu giao diện, tên và chức danh hội đồng, chữ của mọi khối, thứ tự và ẩn hiện từng khối, hội thoại chạy ở phần mở đầu; có khung xem trước |

- **Tài khoản admin đầu tiên:** người đăng ký đầu tiên của hệ thống tự động là quản trị viên. Có thể đặt `ADMIN_USERNAME=tên_đăng_nhập` trong `.env` để chỉ định.
- **Cách hoạt động:** `content.py` lưu nội dung dạng JSON trong bảng `site_content`. Giá trị mặc định lấy từ `knowledge/*.json`. Khi lưu, dữ liệu được kiểm tra hợp lệ và áp dụng ngay vào hệ thống đang chạy; dữ liệu sai bị từ chối và bản cũ được giữ nguyên. "Khôi phục mặc định" xoá bản đã sửa.
- **Kiểm thử:** `python tests/test_content.py`.
- **CSDL:** bảng `users` có thêm cột `is_active`, có thêm bảng `site_content`. Xoá CSDL cũ hoặc thêm cột trước khi chạy.

## Lưu trữ và tài khoản ứng viên
| Dữ liệu | Lưu ở đâu | Thời hạn |
|---|---|---|
| Tài khoản (họ tên, email, mật khẩu băm PBKDF2) | CSDL, bảng `users` | Đến khi người dùng hoặc admin xoá |
| CV: chỉ phần chữ và kết quả phân tích (không giữ file PDF) | CSDL, bảng `cv_documents` | Đến khi người dùng xoá |
| Biên bản, điểm, báo cáo | CSDL, bảng `interviews`, `messages`, `scores` | Đến khi người dùng xoá |
| Ghi âm câu trả lời (opus ~24 kbps) | `storage/audio/<mã buổi>/` | Tự xoá sau `audio_retention_days` (mặc định 30, admin chỉnh được) |
| Ghi âm tạm chưa gửi | `storage/tmp/` | Tự xoá sau 2 giờ |

Trang **Tài khoản** (`/account`, bấm vào tên trên menu) cho phép:
- sửa họ tên và email;
- đổi mật khẩu (đăng xuất các thiết bị khác);
- xem số CV, số buổi và dung lượng đang dùng;
- tải toàn bộ dữ liệu của mình (JSON);
- xoá vĩnh viễn tài khoản cùng mọi dữ liệu (xác nhận bằng mật khẩu).

Admin xoá được tài khoản của người khác (kèm dữ liệu) ở trang Quản trị. Hệ thống không cho xoá quản trị viên cuối cùng.

## Thông báo
- **Thông báo trên web:** biểu tượng chuông trên thanh menu hiện số thông báo chưa đọc. Hệ thống tự tạo thông báo khi:
  - chào mừng tài khoản mới;
  - buổi phỏng vấn kết thúc (hội đồng đang chấm);
  - có kết quả (kèm email kết quả như trước);
  - mật khẩu được đổi;
  - đánh giá được duyệt.
- **Email:** kết quả phỏng vấn luôn được gửi qua email. Các thông báo khác gửi kèm email nếu người dùng bật "Nhận thông báo qua email" ở trang Tài khoản.
- **Thông báo chung:** admin vào Quản trị, mục *Gửi thông báo*, chọn đối tượng (mọi người, ứng viên, quản trị viên), có thể gửi kèm email, và xem số người đã đọc.
- **CSDL:** có thêm bảng `notifications`, cột `users.email_notify`.
