import type { ButtonHTMLAttributes, ReactNode } from 'react'

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> & {
  label: string
  icon: ReactNode
}

export default function IconButton({
  label,
  icon,
  className = '',
  title,
  type = 'button',
  ...props
}: IconButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={`icon-button ${className}`.trim()}
      aria-label={label}
      title={title ?? label}
    >
      {icon}
    </button>
  )
}
