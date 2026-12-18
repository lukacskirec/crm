"use client";

import { studioSvgInner } from "@/lib/studioDraw";

// A landscaping / fence & deck / Christmas lights design drawn over its picture (fills its box).
export default function StudioSvg({ data, base, kind, thumb = false, labels = false, selected = null, draft = null, unit = null, className = "" }) {
  if (!base || !base.w) return null;
  return (
    <svg className={`studio-svg ${className}`} viewBox={`0 0 ${base.w} ${base.h}`} preserveAspectRatio="none" aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: studioSvgInner(data, base, kind, { thumb, labels, selected, draft, unit }) }} />
  );
}
