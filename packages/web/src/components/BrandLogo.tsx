export function BrandLogo({ size = 22 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect x="2" y="2" width="20" height="20" rx="6" fill="var(--acc)" />
      <path
        d="M7 8.5h4.2c2.2 0 3.8 1.45 3.8 3.5s-1.6 3.5-3.8 3.5H7v-7Z"
        stroke="#ffffff"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <circle cx="17.2" cy="8.5" r="1.4" fill="#ffffff" />
      <circle cx="17.2" cy="15.5" r="1.4" fill="#ffffff" opacity="0.6" />
    </svg>
  )
}
