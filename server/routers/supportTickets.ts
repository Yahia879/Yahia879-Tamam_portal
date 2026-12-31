import { router, protectedProcedure } from "../_core/trpc";
import { permissionProcedure } from "../permissions";
import {
  addSupportTicketReplyService,
  cleanupSupportTicketRepliesService,
  createSupportTicketService,
  getAllSupportTicketsService,
  getMySupportTicketsService,
  getSupportTicketByIdService,
  updateSupportTicketStatusService,
} from "../modules/support-tickets/support-tickets.service";
import {
  addSupportTicketReplyInputSchema,
  createSupportTicketInputSchema,
  getAllSupportTicketsInputSchema,
  getSupportTicketByIdInputSchema,
  updateSupportTicketStatusInputSchema,
} from "../modules/support-tickets/support-tickets.validation";

export const supportTicketsRouter = router({
  // إنشاء تذكرة جديدة (لطالبي الخدمة أو من يملكون صلاحية Create_Ticket)
  createTicket: protectedProcedure
    .input(createSupportTicketInputSchema)
    .mutation(async ({ input, ctx }) =>
      createSupportTicketService(ctx.user, input)
    ),

  // جلب التذاكر الخاصة بالمستخدم الحالي فقط
  getMyTickets: protectedProcedure.query(async ({ ctx }) =>
    getMySupportTicketsService(ctx.user)
  ),

  // جلب جميع التذاكر (للمسؤولين فقط) مع إمكانية الفلترة حسب المصدر/النوع/الحالة
  getAllTickets: permissionProcedure("View_Tickets")
    .input(getAllSupportTicketsInputSchema)
    .query(async ({ input }) => getAllSupportTicketsService(input)),

  // الحصول على تذكرة محددة مع التحقق من الهوية والملكية والصلاحيات
  getTicketById: protectedProcedure
    .input(getSupportTicketByIdInputSchema)
    .query(async ({ input, ctx }) =>
      getSupportTicketByIdService(ctx.user, input.id)
    ),

  // إضافة رد على تذكرة
  addReply: protectedProcedure
    .input(addSupportTicketReplyInputSchema)
    .mutation(async ({ input, ctx }) =>
      addSupportTicketReplyService(ctx.user, input)
    ),

  // تحديث حالة التذكرة (للمسؤولين فقط)
  updateStatus: permissionProcedure("View_Tickets")
    .input(updateSupportTicketStatusInputSchema)
    .mutation(async ({ input, ctx }) =>
      updateSupportTicketStatusService(ctx.user, input)
    ),

  // تنظيف الردود التالفة في جميع التذاكر (للمسؤولين)
  cleanupReplies: permissionProcedure("View_Tickets").mutation(async () =>
    cleanupSupportTicketRepliesService()
  ),
});
