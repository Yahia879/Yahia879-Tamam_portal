import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockCheckPermission,
  mockCreateNotification,
  mockInsertSupportTicket,
  mockFindSupportTicketsByUserId,
  mockFindAllSupportTicketsWithUsers,
  mockFindSupportTicketWithUserById,
  mockFindSupportTicketById,
  mockUpdateSupportTicketReplies,
  mockUpdateSupportTicketStatus,
  mockGetUserNameById,
  mockGetActiveUserIds,
} = vi.hoisted(() => ({
  mockCheckPermission: vi.fn(),
  mockCreateNotification: vi.fn(),
  mockInsertSupportTicket: vi.fn(),
  mockFindSupportTicketsByUserId: vi.fn(),
  mockFindAllSupportTicketsWithUsers: vi.fn(),
  mockFindSupportTicketWithUserById: vi.fn(),
  mockFindSupportTicketById: vi.fn(),
  mockUpdateSupportTicketReplies: vi.fn(),
  mockUpdateSupportTicketStatus: vi.fn(),
  mockGetUserNameById: vi.fn(),
  mockGetActiveUserIds: vi.fn(),
}));

vi.mock("../../permissions", () => ({
  checkPermission: mockCheckPermission,
}));

vi.mock("../../routers/notifications", () => ({
  createNotification: mockCreateNotification,
}));

vi.mock("./support-tickets.repository", () => ({
  insertSupportTicket: mockInsertSupportTicket,
  findSupportTicketsByUserId: mockFindSupportTicketsByUserId,
  findAllSupportTicketsWithUsers: mockFindAllSupportTicketsWithUsers,
  findSupportTicketWithUserById: mockFindSupportTicketWithUserById,
  findSupportTicketById: mockFindSupportTicketById,
  updateSupportTicketReplies: mockUpdateSupportTicketReplies,
  updateSupportTicketStatus: mockUpdateSupportTicketStatus,
  findAllSupportTicketsRaw: vi.fn().mockResolvedValue([]),
  getUserNameById: mockGetUserNameById,
  getActiveUserIds: mockGetActiveUserIds,
}));

import {
  addSupportTicketReplyService,
  createSupportTicketService,
  getAllSupportTicketsService,
  getMySupportTicketsService,
  getSupportTicketByIdService,
  updateSupportTicketStatusService,
} from "./support-tickets.service";
import {
  createSupportTicketInputSchema,
  isAllowedSupportUpload,
} from "./support-tickets.validation";

describe("support-tickets module", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckPermission.mockResolvedValue(false);
    mockGetUserNameById.mockResolvedValue("طالب خدمة تجريبي");
    mockGetActiveUserIds.mockResolvedValue([{ id: 1 }, { id: 99 }]);
    mockInsertSupportTicket.mockResolvedValue(42);
    mockCreateNotification.mockResolvedValue(undefined);
  });

  describe("validation", () => {
    it("accepts all three ticket types including improvement", () => {
      for (const ticketType of [
        "technical_issue",
        "improvement",
        "suggestion",
      ] as const) {
        const result = createSupportTicketInputSchema.safeParse({
          ticketType,
          description: "وصف تفصيلي للتذكرة لا يقل عن عشرة أحرف",
          attachments: ["/uploads/support-tickets/shot.png"],
        });
        expect(result.success).toBe(true);
      }
    });

    it("rejects unsafe extensions in attachments and uploads", () => {
      expect(
        createSupportTicketInputSchema.safeParse({
          ticketType: "technical_issue",
          description: "وصف تفصيلي للتذكرة لا يقل عن عشرة أحرف",
          attachments: ["/uploads/support-tickets/evil.svg"],
        }).success
      ).toBe(false);

      expect(
        createSupportTicketInputSchema.safeParse({
          ticketType: "technical_issue",
          description: "وصف تفصيلي للتذكرة لا يقل عن عشرة أحرف",
          attachments: ["//evil.com/file.png"],
        }).success
      ).toBe(false);

      expect(isAllowedSupportUpload("shell.sh", "text/plain")).toBe(false);
      expect(isAllowedSupportUpload("xss.svg", "image/svg+xml")).toBe(false);
      expect(isAllowedSupportUpload("video.mp4", "video/mp4")).toBe(true);
      expect(isAllowedSupportUpload("photo.png", "image/png")).toBe(true);
      expect(isAllowedSupportUpload("report.pdf", "application/pdf")).toBe(true);
    });
  });

  describe("service_requester access & ownership isolation", () => {
    it("allows service_requester to create ticket without Create_Ticket permission and notifies View_Tickets holders", async () => {
      mockCheckPermission.mockImplementation(
        async (userId: number, perm: string) =>
          userId === 99 && perm === "View_Tickets"
      );

      const res = await createSupportTicketService(
        { id: 10, role: "service_requester", name: "خالد" },
        {
          ticketType: "improvement",
          description: "نرغب في تحسين عرض تفاصيل المسجد في صفحة طلباتي",
          attachments: ["/uploads/support-tickets/demo.mp4"],
        }
      );

      expect(res).toEqual({ success: true });
      expect(mockInsertSupportTicket).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 10,
          ticketType: "improvement",
          status: "pending",
        })
      );
      expect(mockCreateNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 99,
          relatedType: "support_ticket",
          relatedId: 42,
        })
      );
    });

    it("returns only the authenticated service_requester's own tickets", async () => {
      mockFindSupportTicketsByUserId.mockResolvedValue([{ id: 5, userId: 10 }]);

      const rows = await getMySupportTicketsService({
        id: 10,
        role: "service_requester",
      });

      expect(mockFindSupportTicketsByUserId).toHaveBeenCalledWith(10);
      expect(rows).toHaveLength(1);
    });

    it("blocks a service_requester from viewing another user's ticket", async () => {
      mockFindSupportTicketWithUserById.mockResolvedValue({
        id: 7,
        userId: 22,
        userRole: "service_requester",
        ticketType: "technical_issue",
        status: "pending",
      });

      await expect(
        getSupportTicketByIdService({ id: 10, role: "service_requester" }, 7)
      ).rejects.toThrow("غير مصرح لك بعرض هذه التذكرة");
    });

    it("blocks a service_requester from replying to another user's ticket", async () => {
      mockFindSupportTicketById.mockResolvedValue({
        id: 7,
        userId: 22,
        ticketType: "technical_issue",
        status: "pending",
        replies: [],
      });

      await expect(
        addSupportTicketReplyService(
          { id: 10, role: "service_requester" },
          { ticketId: 7, message: "محاولة وصول غير مصرح بها" }
        )
      ).rejects.toThrow("غير مصرح لك بالرد على هذه التذكرة");
    });

    it("notifies the service_requester with triggerId when an admin replies", async () => {
      mockCheckPermission.mockResolvedValue(true);
      mockGetUserNameById.mockResolvedValue("موظف الدعم");
      mockFindSupportTicketById.mockResolvedValue({
        id: 15,
        userId: 10,
        ticketType: "suggestion",
        status: "pending",
        replies: [],
      });

      await addSupportTicketReplyService(
        { id: 1, role: "system_admin" },
        { ticketId: 15, message: "تم استلام مقترحك وجاري دراسته" }
      );

      expect(mockUpdateSupportTicketReplies).toHaveBeenCalledTimes(1);
      expect(mockCreateNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 10,
          relatedType: "support_ticket",
          relatedId: 15,
          triggerId: "support_ticket_reply_added",
        })
      );
    });
  });

  describe("admin merged tickets & filtering", () => {
    it("merges staff and service_requester tickets and filters by requesterType and ticketType", async () => {
      mockFindAllSupportTicketsWithUsers.mockResolvedValue([
        {
          id: 1,
          userId: 3,
          userRole: "financial",
          ticketType: "technical_issue",
          status: "pending",
        },
        {
          id: 2,
          userId: 10,
          userRole: "service_requester",
          ticketType: "improvement",
          status: "pending",
        },
        {
          id: 3,
          userId: 11,
          userRole: "service_requester",
          ticketType: "suggestion",
          status: "resolved",
        },
      ]);

      const all = await getAllSupportTicketsService();
      expect(all.map(t => t.requesterType)).toEqual([
        "staff",
        "service_requester",
        "service_requester",
      ]);

      const requestersOnly = await getAllSupportTicketsService({
        requesterType: "service_requester",
      });
      expect(requestersOnly.map(t => t.id)).toEqual([2, 3]);

      const staffOnly = await getAllSupportTicketsService({
        requesterType: "staff",
      });
      expect(staffOnly.map(t => t.id)).toEqual([1]);

      const improvementsOnly = await getAllSupportTicketsService({
        ticketType: "improvement",
      });
      expect(improvementsOnly.map(t => t.id)).toEqual([2]);
    });

    it("adds improvement auto-reply and notifies owner on status update", async () => {
      mockGetUserNameById.mockResolvedValue("أحمد الدعم");
      mockFindSupportTicketById.mockResolvedValue({
        id: 20,
        userId: 10,
        ticketType: "improvement",
        status: "pending",
        replies: [],
      });

      await updateSupportTicketStatusService(
        { id: 1, role: "system_admin" },
        { ticketId: 20, status: "resolved" }
      );

      expect(mockUpdateSupportTicketStatus).toHaveBeenCalledWith(
        20,
        expect.objectContaining({
          status: "resolved",
          replies: expect.arrayContaining([
            expect.objectContaining({
              senderName: "أحمد الدعم",
              message: expect.stringContaining("طلب التحسين"),
            }),
          ]),
        })
      );
      expect(mockCreateNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 10,
          relatedType: "support_ticket",
          relatedId: 20,
          triggerId: "support_ticket_status_changed",
        })
      );
      expect(mockCreateNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 10,
          relatedType: "support_ticket",
          relatedId: 20,
          triggerId: "support_ticket_reply_added",
        })
      );
    });
  });
});
