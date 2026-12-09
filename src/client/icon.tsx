import React from "react";
import workbenchIcon from "../../assets/icon.svg";
const paths: Record<string, string> = {
  search: "m21 21-4.5-4.5M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0",
  settings: "M4 7h16M4 17h16M8 4v6m8 4v6",
  arrow: "m14 5-7 7 7 7",
  next: "m9 5 7 7-7 7",
  refresh: "M20 7v5h-5M4 17v-5h5M6.1 6a8 8 0 0 1 13 3M4.9 15a8 8 0 0 0 13 3",
  close: "m6 6 12 12M6 18 18 6",
  anchor: "M12 3v18M8 7h8M4 13c0 10 16 10 16 0M2 15l2-2 2 2m12 0 2-2 2 2",
  like: "M7 10v11H3V10h4Zm0 10h11l3-10H14l1-6-3-1-5 9",
  comment: "M21 11.5a9 9 0 1 1-17 4L3 22l6-2a9 9 0 0 0 12-8.5",
  star: "m12 2 3 6 7 1-5 5 1 8-6-4-6 4 1-8-5-5 7-1 3-6",
  link: "M10 14 14 10M8 16l-2 2a4 4 0 0 1-5-5l5-5a4 4 0 0 1 5 0m2 0 2-2a4 4 0 0 1 5 5l-5 5a4 4 0 0 1-5 0",
};
export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name] ?? paths.link} />
    </svg>
  );
}
export function Brand({ size = 32 }: { size?: number }) {
  return (
    <span
      className="scys-brand"
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: size * 0.58 }}
    >
      生
    </span>
  );
}

export function SidebarBrand({
  size = 20,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <img
      className={className}
      src={workbenchIcon}
      alt=""
      width={size}
      height={size}
      style={{ flexShrink: 0 }}
    />
  );
}
