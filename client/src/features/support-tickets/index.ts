export { AttachmentPreviewModal } from "./components/AttachmentPreviewModal";
export { CreateTicketDialog } from "./components/CreateTicketDialog";
export { FileThumbnail } from "./components/FileThumbnail";
export { RequesterSupportView } from "./components/RequesterSupportView";
export { SupportConversationPanel } from "./components/SupportConversationPanel";
export { SupportFaqSheet, type FaqEntry } from "./components/SupportFaqSheet";
export { SupportInboxWorkspace } from "./components/SupportInboxWorkspace";
export { SupportStatsBar } from "./components/SupportStatsBar";
export {
  SenderAvatar,
  SenderIdentityBadge,
  TicketStatusBadge,
  TicketTypeIcon,
  TicketTypePill,
} from "./components/SupportTicketBadges";
export { SupportTicketCard } from "./components/SupportTicketCard";
export { SupportTicketRow } from "./components/SupportTicketRow";
export { useSupportTicketUploads } from "./hooks/useSupportTicketUploads";
export { uploadSupportAttachment } from "./services/supportTicketsApi";
export {
  formatRelativeDate,
  getAttachmentKind,
  getRequesterType,
  getRoleDisplayLabel,
  getSafeAttachments,
  getSafeReplies,
  getTicketTypeLabel,
  SUPPORT_FILE_ACCEPT,
  type SupportRequesterFilter,
  type SupportRequesterType,
  type SupportTicketStatus,
  type SupportTicketType,
} from "./utils/ticketHelpers";
