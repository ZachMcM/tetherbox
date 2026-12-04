"use client"

import * as React from "react"
import { cn } from "cn"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@tetherbox/ui/components/dialog"
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@tetherbox/ui/components/drawer"
import { useIsMobile } from "@tetherbox/ui/hooks/use-mobile"

const ResponsiveDialogContext = React.createContext(false)

function useIsDrawer() {
  return React.useContext(ResponsiveDialogContext)
}

function ResponsiveDialog({
  open,
  onOpenChange,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  children: React.ReactNode
}) {
  const isMobile = useIsMobile()

  return (
    <ResponsiveDialogContext.Provider value={isMobile}>
      {isMobile ? (
        <Drawer open={open} onOpenChange={onOpenChange} showSwipeHandle>
          {children}
        </Drawer>
      ) : (
        <Dialog open={open} onOpenChange={onOpenChange}>
          {children}
        </Dialog>
      )}
    </ResponsiveDialogContext.Provider>
  )
}

function ResponsiveDialogContent({
  className,
  dialogClassName,
  drawerClassName,
  overlaySwipeHandle = false,
  showCloseButton = true,
  children,
}: {
  className?: string
  dialogClassName?: string
  drawerClassName?: string
  overlaySwipeHandle?: boolean
  showCloseButton?: boolean
  children: React.ReactNode
}) {
  if (useIsDrawer()) {
    return (
      <DrawerContent
        className={drawerClassName}
        overlaySwipeHandle={overlaySwipeHandle}
      >
        <div
          data-slot="responsive-dialog-content"
          className={cn(
            "flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))]",
            className
          )}
        >
          {children}
        </div>
      </DrawerContent>
    )
  }

  return (
    <DialogContent
      className={cn(className, dialogClassName)}
      showCloseButton={showCloseButton}
    >
      {children}
    </DialogContent>
  )
}

function ResponsiveDialogHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return useIsDrawer() ? (
    <div
      data-slot="responsive-dialog-header"
      className={cn("flex flex-col gap-1.5", className)}
      {...props}
    />
  ) : (
    <DialogHeader className={className} {...props} />
  )
}

function ResponsiveDialogFooter({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return useIsDrawer() ? (
    <div
      data-slot="responsive-dialog-footer"
      className={cn("mt-auto flex flex-col-reverse gap-2 pt-2", className)}
      {...props}
    />
  ) : (
    <DialogFooter className={className} {...props} />
  )
}

function ResponsiveDialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogTitle>) {
  return useIsDrawer() ? (
    <DrawerTitle className={className} {...props} />
  ) : (
    <DialogTitle className={className} {...props} />
  )
}

function ResponsiveDialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogDescription>) {
  return useIsDrawer() ? (
    <DrawerDescription className={cn("text-pretty", className)} {...props} />
  ) : (
    <DialogDescription className={className} {...props} />
  )
}

export {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
}
