import React from "react";
import { Button } from "./ui/picker/controls.tsx";

export function ReaderImage({
  src,
  alt,
  title,
  width,
  height,
}: {
  src: string;
  alt: string;
  title?: string;
  width?: number;
  height?: number;
}) {
  const [failed, setFailed] = React.useState<string>();
  if (failed === src) {
    return (
      <span className="scys-image-error" role="status">
        图片加载失败
        <Button
          variant="outline"
          className="scys-button"
          onClick={() => setFailed(undefined)}
        >
          重新加载
        </Button>
        <a href={src} target="_blank" rel="noopener noreferrer">
          查看原图 ↗
        </a>
      </span>
    );
  }
  return (
    <img
      className="scys-reader-image"
      src={src}
      alt={alt}
      title={title}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(src)}
    />
  );
}
