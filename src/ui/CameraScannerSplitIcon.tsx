import { useId } from "react";

interface CameraScannerSplitIconProps {
  className?: string;
}

/**
 * Icono dividido en diagonal: cámara minimalista arriba-izquierda y escáner de documentos abajo-derecha.
 */
export function CameraScannerSplitIcon({ className }: CameraScannerSplitIconProps) {
  const uid = useId();
  const topLeftClipId = `${uid}-tl`;
  const bottomRightClipId = `${uid}-br`;

  return (
    <svg
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <clipPath id={topLeftClipId}>
          <polygon points="0,0 22,0 0,22" />
        </clipPath>
        <clipPath id={bottomRightClipId}>
          <polygon points="24,2 24,24 2,24" />
        </clipPath>
      </defs>

      <g clipPath={`url(#${topLeftClipId})`}>
        <path d="M2.5 7.5a1.5 1.5 0 0 1 1.5-1.5h1.6l.9-1.5h3.5l.9 1.5h1.6a1.5 1.5 0 0 1 1.5 1.5v5.5a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5V7.5Z" />
        <circle cx="8.25" cy="10.25" r="2.1" />
      </g>

      <line x1="20.5" y1="3.5" x2="3.5" y2="20.5" />

      <g clipPath={`url(#${bottomRightClipId})`}>
        <path d="M17.5 10.5H20a1.2 1.2 0 0 1 1.2 1.2v2.3" />
        <path d="M21.2 17.5v2.3a1.2 1.2 0 0 1-1.2 1.2h-2.5" />
        <path d="M13.5 21H11a1.2 1.2 0 0 1-1.2-1.2v-2.3" />
        <path d="M13.2 14.2h4.8" />
        <path d="M12.5 17h5.5" />
      </g>
    </svg>
  );
}
