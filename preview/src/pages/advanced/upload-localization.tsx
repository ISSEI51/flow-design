import type { ComponentProps } from "react"

import { FileUploadItem, formatFileSize } from "@/components/ui/file-upload"

import { usePreviewLocale } from "../../preview-locale"

const englishStatus: Record<ComponentProps<typeof FileUploadItem>["status"], string> = {
  selected: "Ready to upload",
  validating: "Checking file",
  uploading: "Uploading",
  uploaded: "Upload complete; waiting for processing",
  processing: "Processing data",
  done: "Complete",
  error: "Failed",
  canceled: "Canceled",
}

export const englishValidationLabels = {
  duplicate: () => "This file is already selected",
  type: (_file: File, extensions: readonly string[]) => extensions.length ? `Choose a ${extensions.join(" or ")} file` : "This file type is not allowed",
  size: (file: File, maxSize: number) => `Choose a file no larger than ${formatFileSize(maxSize)} (this file is ${formatFileSize(file.size)})`,
  count: (maxFiles: number) => `You can select up to ${maxFiles} files`,
}

export function LocalizedFileUploadItem(props: ComponentProps<typeof FileUploadItem>) {
  const en = usePreviewLocale() === "en"
  if (!en) return <FileUploadItem {...props} />
  return <FileUploadItem
    {...props}
    error={props.error === "通信が切断されました。ネットワークの接続を確かめて、再試行してください。" ? "Connection lost. Check your network and try again." : props.error}
    statusLabel={props.statusLabel ?? englishStatus[props.status]}
    labels={{
      remove: "Remove from list",
      cancel: "Cancel",
      retry: "Retry",
      removeAria: (name) => `Remove ${name} from list`,
      cancelAria: (name) => `Cancel ${name}`,
      retryAria: (name) => `Retry ${name}`,
      progress: (name, status) => `${name} ${status === "validating" ? "validation" : status === "processing" ? "processing" : "upload"} progress`,
      ...props.labels,
    }}
  />
}
