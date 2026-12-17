"""LUẬT GIÁM SÁT GIAN LẬN (thuần logic, kiểm thử được; API ở main.report_integrity).

- Rời tab / chuyển cửa sổ / thoát toàn màn hình từ INTEGRITY_MIN_SECONDS giây trở lên = 1 lần vi phạm.
- Hai sự kiện cách nhau < 2 giây (rời tab thường kéo theo mất focus và thoát toàn màn hình) chỉ tính 1 lần.
- Giám sát qua webcam (bắt buộc bật camera): tắt camera, rời khung hình ≥ 5 giây, có người khác ≥ 3 giây,
  nhìn ra ngoài màn hình ≥ 6 giây = 1 lần vi phạm (ngưỡng thời gian đo ở trình duyệt).
- Cố dán / sao chép nội dung, dùng nhiều màn hình: bị chặn hoặc nhắc ở trình duyệt, chỉ ghi nhận, không tính vi phạm.
- Được cảnh cáo INTEGRITY_MAX_WARNINGS lần; vi phạm lần tiếp theo -> kết thúc buổi phỏng vấn, kết luận Không đạt.
"""
COUNTED_KINDS = {"tab_hidden", "window_blur", "fullscreen_exit", "camera_off", "no_face", "multi_face", "look_away"}
DEDUP_SECONDS = 2.0


def decide(kind: str, seconds: float, since_last_counted: float | None, violations_before: int,
           max_warnings: int, min_seconds: float) -> tuple[bool, bool, int]:
    """Trả về (có tính vi phạm, có kết thúc buổi, tổng số vi phạm sau sự kiện này)."""
    duplicate = since_last_counted is not None and since_last_counted < DEDUP_SECONDS
    counted = kind in COUNTED_KINDS and seconds >= min_seconds and not duplicate
    total = violations_before + (1 if counted else 0)
    return counted, counted and total > max_warnings, total
