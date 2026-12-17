/**
 * Biểu mẫu sinh từ "schema" (danh sách trường) – dùng chung cho mọi trang soạn nội dung của Quản trị.
 * Kiểu trường: text, textarea, number, select, color, checkbox, lines (danh sách chuỗi, mỗi dòng một mục),
 *              object (nhóm trường), list (danh sách đối tượng: thêm, xoá, đổi thứ tự).
 */
import { useState } from "react";

const set = (obj, key, val) => ({ ...obj, [key]: val });

function Field({ f, value, onChange }) {
  const id = `f-${f.key}-${Math.random().toString(36).slice(2, 7)}`;
  const label = <span className="sf-label">{f.label}{f.hint && <small className="muted"> {f.hint}</small>}</span>;
  switch (f.type) {
    case "textarea":
      return <label className="sf-field" htmlFor={id}>{label}
        <textarea id={id} rows={f.rows || 4} value={value ?? ""} onChange={(e) => onChange(e.target.value)} className={f.mono ? "mono" : ""} /></label>;
    case "number":
      return <label className="sf-field sf-short" htmlFor={id}>{label}
        <input id={id} type="number" step={f.step || 1} min={f.min} max={f.max} value={value ?? ""}
          onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))} /></label>;
    case "select":
      return <label className="sf-field sf-short" htmlFor={id}>{label}
        <select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
          {!f.required && <option value="">–</option>}
          {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select></label>;
    case "color":
      return <label className="sf-field sf-short" htmlFor={id}>{label}
        <span className="sf-color"><input id={id} type="color" value={value || "#000000"} onChange={(e) => onChange(e.target.value)} />
          <input value={value || ""} onChange={(e) => onChange(e.target.value)} aria-label={`${f.label} (mã màu)`} /></span></label>;
    case "checkbox":
      return <label className="sf-check"><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} /> {f.label}</label>;
    case "lines":
      return <label className="sf-field" htmlFor={id}>{label}
        <textarea id={id} rows={f.rows || 3} value={(value || []).join("\n")}
          onChange={(e) => onChange(e.target.value.split("\n").map((x) => x.trimStart()).filter((x, i, arr) => x || i === arr.length - 1))} />
        <small className="muted">Mỗi dòng một mục</small></label>;
    case "object":
      return <fieldset className="sf-group"><legend>{f.label}</legend>
        <SchemaForm fields={f.fields} value={value || {}} onChange={onChange} /></fieldset>;
    case "list":
      return <ListField f={f} value={value || []} onChange={onChange} />;
    default:
      return <label className="sf-field" htmlFor={id}>{label}
        <input id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value)} placeholder={f.placeholder} /></label>;
  }
}

function ListField({ f, value, onChange }) {
  const [open, setOpen] = useState(f.openAll ? -2 : -1);
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
    if (open === i) setOpen(j);
  };
  return (
    <fieldset className="sf-group">
      <legend>{f.label} <span className="muted small">({value.length})</span></legend>
      {value.map((item, i) => {
        const isOpen = f.inline || open === -2 || open === i;
        return (
          <div key={i} className={`sf-item ${isOpen ? "open" : ""}`}>
            <div className="sf-item-head">
              {!f.inline && <button type="button" className="link-btn" onClick={() => setOpen(open === i ? -1 : i)}>
                <strong>{(f.itemTitle && f.itemTitle(item, i)) || `Mục ${i + 1}`}</strong></button>}
              {f.inline && <span className="sf-item-title">{(f.itemTitle && f.itemTitle(item, i)) || `Mục ${i + 1}`}</span>}
              <span className="row-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Lên trên">Lên</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => move(i, 1)} disabled={i === value.length - 1} aria-label="Xuống dưới">Xuống</button>
                {!f.fixed && <button type="button" className="btn btn-ghost btn-sm danger" onClick={() => onChange(value.filter((_, k) => k !== i))}>Xoá</button>}
              </span>
            </div>
            {isOpen && <SchemaForm fields={f.fields} value={item} onChange={(v) => onChange(value.map((x, k) => (k === i ? v : x)))} />}
          </div>
        );
      })}
      {!f.fixed && <button type="button" className="btn btn-sm" onClick={() => { onChange([...value, f.newItem ? f.newItem() : {}]); setOpen(value.length); }}>
        + {f.addLabel || "Thêm"}</button>}
    </fieldset>
  );
}

export default function SchemaForm({ fields, value, onChange }) {
  return (
    <div className="sf">
      {fields.map((f) => (f.show && !f.show(value) ? null : (
        <Field key={f.key} f={f} value={value?.[f.key]} onChange={(v) => onChange(set(value || {}, f.key, v))} />
      )))}
    </div>
  );
}
