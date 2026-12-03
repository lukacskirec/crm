"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

// Input with an icon, a label that floats up on focus, and show/hide for passwords.
export default function AuthField({ icon: Icon, label, type = "text", value, onChange, ...rest }) {
  const [show, setShow] = useState(false);
  const isPw = type === "password";
  return (
    <label className={`afield ${value ? "filled" : ""}`}>
      {Icon && <Icon size={19} className="afield-icon" />}
      <input
        type={isPw && show ? "text" : type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder=" "
        {...rest}
      />
      <span className="afield-label">{label}</span>
      {isPw && (
        <button type="button" className="afield-eye" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"}>
          {show ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      )}
    </label>
  );
}
