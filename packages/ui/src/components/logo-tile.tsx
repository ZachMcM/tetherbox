import type * as React from "react"
import { cn } from "cn"

const sizeClasses = {
  sm: "size-6 rounded-md [&>svg]:size-3.5",
  default: "size-8 rounded-lg [&>svg]:size-4",
} as const

function LogoTile({
  size = "default",
  className,
  ...props
}: React.ComponentProps<"span"> & { size?: keyof typeof sizeClasses }) {
  return (
    <span
      data-slot="logo-tile"
      data-size={size}
      className={cn(
        "inline-flex shrink-0 items-center justify-center border border-border bg-background dark:border-input dark:bg-input/30",
        sizeClasses[size],
        className
      )}
      {...props}
    />
  )
}

export { LogoTile }
