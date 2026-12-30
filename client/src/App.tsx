import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route as WouterRoute, Switch, Redirect, useLocation, useSearch } from "wouter";
import { recordWebLog } from "@/lib/runtimeLog";
import { RUNTIME_LOG_PATH } from "@shared/runtimeLogPermission";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { DocumentTitleProvider } from "./contexts/DocumentTitleContext";
import { RequesterRex } from "./features/siraj-agent";
import { applyBrandIdentityToDOM, fetchBrandTheme, loadLocalBrandIdentity } from "./features/branding";
import { sanitizeBrandIdentity } from "@shared/brandIdentity";

// الصفحات العامة
import Home from "./pages/Home";
import LandingPage from "./pages/LandingPage";
import Login from "./pages/Login";
import AdminLogin from "./pages/AdminLogin";
import Register from "./pages/Register";

// لوحات التحكم
import Dashboard from "./pages/Dashboard";
import InformationDashboard from "./pages/InformationDashboard";
import BoardDashboard from "./pages/BoardDashboard";
import RequesterDashboard from "./pages/RequesterDashboard";
import MawasimStaff, { MawasimRequestDetailsPage, MawasimSettingsPage } from "./pages/MawasimStaff";
import MawasimWorkOrderBatch from "./pages/MawasimWorkOrderBatch";
import { MawasimAssignmentsPage } from "./features/mawasim/components/MawasimAssignmentsPage";
import { MawasimAssignOrdersPage } from "./features/mawasim/components/MawasimAssignOrdersPage";
import { MawasimWorkOrderGroupsPage } from "./features/mawasim/components/MawasimWorkOrderGroupsPage";
import { MAWASIM_ASSIGN_WORK_ORDERS_PATH, MAWASIM_WORK_ORDER_GROUPS_PATH } from "@shared/mawasimAssignments";
import MawasimWorkOrderPrint from "./pages/MawasimWorkOrderPrint";
import MawasimPortal from "./pages/MawasimPortal";
import SeasonalRequestCreate from "./pages/SeasonalRequestCreate";
import RequesterEvaluations from "./pages/RequesterEvaluations";
import RequesterApprovals from "./pages/RequesterApprovals";
import RequesterApprovalDetails from "./pages/RequesterApprovalDetails";

// صفحات المساجد
import Mosques from "./pages/Mosques";
import MosqueDetails from "./pages/MosqueDetails";
import MosqueForm from "./pages/MosqueForm";
import MosquesMap from "./pages/MosquesMap";
import MyMosques from "./pages/MyMosques";
import RequesterMosqueForm from "./pages/RequesterMosqueForm";
import RequesterMosqueDetails from "./pages/RequesterMosqueDetails";

import EditImam from "./pages/EditImam";

// صفحات الطلبات
import Requests from "./pages/Requests";
import RequestDetails from "./pages/RequestDetailsNew";
import SedanaEvaluationPage from "./pages/SedanaEvaluationPage";
import SedanaProcurementPage from "./pages/SedanaProcurementPage";
import SedanaCsrLetterPrint from "./pages/SedanaCsrLetterPrint";
import SedanaPurchaseOrderPrint from "./pages/SedanaPurchaseOrderPrint";
import SedanaExecutionPage from "./pages/SedanaExecutionPage";
import NewSedanaInwardOrderPage from "./pages/NewSedanaInwardOrderPage";
import NewSedanaOutboundOrderPage from "./pages/NewSedanaOutboundOrderPage";
import SedanaDeliveryOrderPrint from "./pages/SedanaDeliveryOrderPrint";
import SedanaBulkPurchasingPage from "./pages/SedanaBulkPurchasingPage";
import PurchaseOrdersList from "./pages/PurchaseOrdersList";
import CreatePurchaseOrderPage from "./pages/CreatePurchaseOrderPage";
import CsrLettersList from "./pages/CsrLettersList";
import CreateCsrLetterPage from "./pages/CreateCsrLetterPage";
import OrdersAndLettersReview from "./pages/OrdersAndLettersReview";
import RequestForm from "./pages/RequestForm";
import TrackRequest from "./pages/TrackRequest";
import MosqueServiceRequest from "./pages/MosqueServiceRequest";
import MyRequests from "./pages/MyRequests";
import { DynamicServiceRequestForm } from "./pages/DynamicServiceRequestForm";

// صفحات المستخدمين
import UsersManagement from "./pages/UsersManagement";
import UserDetails from "./pages/UserDetails";
import UserEdit from "./pages/UserEdit";

// صفحات المشاريع
import Projects from "./pages/Projects";
import ProjectDetails from "./pages/ProjectDetails";
import ProjectManagement from "./pages/ProjectManagement";
import ProjectDetailsPage from "./pages/ProjectDetailsPage";
import NewMultiMosqueProjectPage from "./pages/NewMultiMosqueProjectPage";
import ProjectReportsHubPage from "./pages/ProjectReportsHubPage";
import NewProjectReportPage from "./pages/NewProjectReportPage";
import FollowUpReportPage from "./pages/FollowUpReportPage";
import ProjectReportPrintPage from "./pages/ProjectReportPrintPage";
import SemiMonthlyReportPage from "./pages/SemiMonthlyReportPage";
import MonthlyReportPage from "./pages/MonthlyReportPage";
import QuarterlyReportPage from "./pages/QuarterlyReportPage";
import VisitReportPage from "./pages/VisitReportPage";

// صفحات أخرى
import Partners from "./pages/Partners";
import Branding from "./pages/Branding";
import Settings from "./pages/Settings";
import HomeBannerSettings from "./pages/HomeBannerSettings";
import Profile from "./pages/Profile";
import Notifications from "./pages/Notifications";
import NotificationCustomization from "./pages/NotificationCustomization";
import NotificationCenter from "./pages/NotificationCenter";
import RequestEvaluation from "./pages/RequestEvaluation";
import PublicEvaluation from "./pages/PublicEvaluation";
import BeneficiarySatisfaction from "./pages/BeneficiarySatisfaction";
import Reports from "./pages/Reports";
import PendingReports from "./pages/PendingReports";
import AnalyticsHub from "./pages/AnalyticsHub";

// صفحات الموردين
import SupplierRegistration from "./pages/SupplierRegistration";
import ModernSupplierRegistration from "./pages/ModernSupplierRegistration";
import SuppliersManagement from "./pages/SuppliersManagement";
import SupplierDetails from "./pages/SupplierDetails";
import AddSupplier from "./pages/AddSupplier";
import EditSupplier from "./pages/EditSupplier";
import OrganizationSettings from "./pages/OrganizationSettings";
import ContractForm from "./pages/ContractForm";
import ContractPreview from "./pages/ContractPreview";
import ContractPrint from "./pages/ContractPrint";
import FieldInspectionForm from "./pages/FieldInspectionForm";
import FieldVisitSchedule from "./pages/FieldVisitSchedule";
import FieldVisitsCalendar from "./pages/FieldVisitsCalendar";
import QuickResponseReportForm from "./pages/QuickResponseReportForm";
import QuickRequestCreate from "./pages/QuickRequestCreate";
import BOQ from "./pages/BOQ";
import Quotations from "./pages/Quotations";
import SedanaQuotations from "./pages/SedanaQuotations";
import FinancialApproval from "./pages/FinancialApproval";
import CategoriesManagement from "./pages/CategoriesManagement";
import ContractTemplates from "./pages/ContractTemplates";
import TemplatePreview from "./pages/TemplatePreview";
import TemplatePrint from "./pages/TemplatePrint";
import ContractsList from "./pages/ContractsList";
import DisbursementRequests from "./pages/DisbursementRequests";
import Handovers from "./pages/Handovers";
import FinalReportForm from "./pages/FinalReportForm";
import FinalReportView from "./pages/FinalReportView";
import AssignFinalReport from "./pages/AssignFinalReport";
import KPIDashboard from "./pages/KPIDashboard";
import NewDisbursementRequest from "./pages/NewDisbursementRequest";
import NewMilestoneRequest from "./pages/NewMilestoneRequest";
import EditMilestonePage from "./pages/EditMilestonePage";
import NewLinkedDisbursementRequest from "./pages/NewLinkedDisbursementRequest";
import EditLinkedDisbursementRequest from "./pages/EditLinkedDisbursementRequest";
import NewDisbursementOrder from "./pages/NewDisbursementOrder";
import NewDirectDisbursementOrder from "./pages/NewDirectDisbursementOrder";
import DisbursementOrderPrint from "./pages/DisbursementOrderPrint";
import DisbursementRequestPrint from "./pages/DisbursementRequestPrint";
import ReceiptVoucherPrint from "./pages/ReceiptVoucherPrint";
import ReceiptVouchers from "./pages/ReceiptVouchers";
import NewReceiptVoucherPage from "./pages/NewReceiptVoucherPage";
import FundPage from "./pages/FundPage";
import NewFundTransferPage from "./pages/NewFundTransferPage";
import CustodyRequests from "./pages/CustodyRequests";
import NewCustodyRequest from "./pages/NewCustodyRequest";
import CustodyRequestPrint from "./pages/CustodyRequestPrint";
import ProgressReports from "./pages/ProgressReports";
import ProgressReportPrint from "./pages/ProgressReportPrint";
import FieldVisitReportPrint from "./pages/FieldVisitReportPrint";
import QuickResponseReportPrint from "./pages/QuickResponseReportPrint";
import QuickRequestReportPrint from "./pages/QuickRequestReportPrint";
import DisbursementOrders from "./pages/DisbursementOrders";
import DisbursementOrderDetails from "./pages/DisbursementOrderDetails";
import EditPaymentPage from "./pages/EditPaymentPage";
import FinancialDashboard from "./pages/FinancialDashboard";
import FinancialReport from "./pages/FinancialReport";
import StageSettings from "./pages/StageSettings";
import ActionSettings from "./pages/ActionSettings";
import Escalation from "./pages/Escalation";
import Roles from "./pages/Roles";
import RoleEdit from "./pages/RoleEdit";
import RolePermissions from "./pages/RolePermissions";
import UserPermissions from "./pages/UserPermissions";
import PermissionsAuditLog from "./pages/PermissionsAuditLog";
import JobPositions from "./pages/JobPositions";
import StaffManagement from "./pages/StaffManagement";
import ProgramCustomization from "./pages/ProgramCustomization";
import FormsCustomization from "./pages/FormsCustomization";
import FormsCustomizationEvaluation from "./pages/FormsCustomizationEvaluation";
import FormsCustomizationServices from "./pages/FormsCustomizationServices";
import FormsCustomizationServiceDetail from "./pages/FormsCustomizationServiceDetail";
import FormsCustomizationRegistration from "./pages/FormsCustomizationRegistration";
import FormsCustomizationRegistrationDetail from "./pages/FormsCustomizationRegistrationDetail";
import FormsCustomizationDashboard from "./pages/FormsCustomizationDashboard";
import FormsCustomizationAnalytics from "./pages/FormsCustomizationAnalytics";
import FormsCustomizationOption2 from "./pages/FormsCustomizationOption2";
import FormsCustomizationEscalation from "./pages/FormsCustomizationEscalation";
import SupportTickets from "./pages/SupportTickets";
import AdminGuard from "./components/AdminGuard";
import GuestGuard from "./components/GuestGuard";
import ProtectedRoute from "./components/ProtectedRoute";
import PermissionRouteGuard from "./components/PermissionRouteGuard";
import Unauthorized from "./pages/Unauthorized";
import DebugUser from "./pages/DebugUser";
import { lazy, Suspense, useEffect } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "./_core/hooks/useAuth";
import { consumeSuspensionMessage } from "@/lib/authGuard";
import { toast } from "sonner";

// مكوّن يطبّق ألوان وخطوط ونمط الهوية البصرية على متغيرات CSS عند تحميل التطبيق
function BrandColorApplier() {
  const { data: orgSettings } = trpc.organization.getSettings.useQuery();
  useEffect(() => {
    const local = loadLocalBrandIdentity();
    if (local) {
      applyBrandIdentityToDOM(local.colors, local.extended);
    }
    let active = true;
    fetchBrandTheme().then((apiData) => {
      if (active && apiData?.theme) {
        applyBrandIdentityToDOM(apiData.theme.colors, apiData.theme.extended);
      }
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!orgSettings) return;
    const s = orgSettings as any;
    const local = loadLocalBrandIdentity();
    const merged = sanitizeBrandIdentity({
      colors: {
        colorPrimary1: s.colorPrimary1 || local?.colors.colorPrimary1,
        colorPrimary2: s.colorPrimary2 || local?.colors.colorPrimary2,
        colorSecondary1: s.colorSecondary1 || local?.colors.colorSecondary1,
        colorSecondary2: s.colorSecondary2 || local?.colors.colorSecondary2,
        colorSecondary3: s.colorSecondary3 || local?.colors.colorSecondary3,
        colorSecondary4: s.colorSecondary4 || local?.colors.colorSecondary4,
        colorSecondary5: s.colorSecondary5 || local?.colors.colorSecondary5,
      },
      extended: local?.extended,
    });
    applyBrandIdentityToDOM(merged.colors, merged.extended);
  }, [orgSettings]);
  return null;
}

/**
 * مكوّن يعرض تنبيه الإيقاف عند وصول المستخدم بعد تعليق دوره.
 * يقرأ الرسالة من sessionStorage (مرة واحدة) ويعرضها كـ Toast.
 */
function SuspensionNotifier() {
  useEffect(() => {
    const msg = consumeSuspensionMessage();
    if (msg) {
      // تأخير بسيط لضمان أن Toaster جاهز للعرض
      setTimeout(() => {
        toast.error(msg, {
          duration: 8000,
          description: "تم تسجيل خروجك تلقائياً",
        });
      }, 300);
    }
  }, []);
  return null;
}

// مكون لحماية المسارات الإدارية
const AdminRoute = ({ component: Component }: { component: React.ComponentType }) => (
  <AdminGuard>
    <Component />
  </AdminGuard>
);

// مكون لحماية مسارات الضيوف (يمنع المسجلين من الدخول لصفحات تسجيل الدخول)
const GuestRoute = ({ component: Component }: { component: React.ComponentType }) => (
  <GuestGuard>
    <Component />
  </GuestGuard>
);

// مكون لحماية مسارات طالبي الخدمة
const RequesterRoute = ({ component: Component }: { component: React.ComponentType }) => (
  <ProtectedRoute allowedRoles={["service_requester"]}>
    <Component />
  </ProtectedRoute>
);

// مكون وسيط لاختيار صفحة الطلبات المناسبة حسب دور المستخدم
const MyRequestsWrapper = () => {
  const { user } = useAuth();
  if (user?.role === "service_requester") return <MyRequests />;
  return <Requests initialAssignedToMe={true} />;
};

// مكون وسيط لاختيار صفحة تفاصيل المسجد المناسبة حسب دور المستخدم
const MosqueDetailsWrapper = () => {
  const { user } = useAuth();
  if (user?.role === "service_requester") return <RequesterMosqueDetails />;
  return <MosqueDetails />;
};

const Route: typeof WouterRoute = props => {
  const [location] = useLocation();
  const template = typeof props.path === "string" ? props.path : "unmatched";
  useEffect(() => {
    recordWebLog("action", { operation: "route." + template });
  }, [location, template]);
  return <WouterRoute {...props} />;
};

const RuntimeLogs = lazy(() => import("./pages/RuntimeLogs"));

function Router() {
  return (
    <PermissionRouteGuard>
    <Switch>
      {/* صفحة 403 - غير مصرح */}
      <Route path="/403" component={Unauthorized} />
      
      {/* الصفحات العامة */}
      <Route path="/" component={LandingPage} />
      <Route path="/login">{() => <GuestRoute component={Login} />}</Route>
      <Route path="/admin/login">{() => <GuestRoute component={AdminLogin} />}</Route>
      <Route path="/register">{() => <GuestRoute component={Register} />}</Route>
      <Route path="/track" component={TrackRequest} />
      <Route path="/service-request" component={MosqueServiceRequest} />
      <Route path="/debug-user" component={DebugUser} />
      
      {/* لوحات التحكم */}
      <Route path="/dashboard">{() => <AdminRoute component={Dashboard} />}</Route>
      <Route path="/information-dashboard">{() => <AdminRoute component={InformationDashboard} />}</Route>
      <Route path="/dashboard/detailed">{() => <AdminRoute component={InformationDashboard} />}</Route>
      <Route path="/board-dashboard">{() => <AdminRoute component={BoardDashboard} />}</Route>
      <Route path="/board-executive">{() => <AdminRoute component={BoardDashboard} />}</Route>
      <Route path="/board-analytics">{() => <AdminRoute component={BoardDashboard} />}</Route>
      <Route path="/requester">{() => <RequesterRoute component={RequesterDashboard} />}</Route>
      <Route path="/requester/dashboard">{() => <RequesterRoute component={RequesterDashboard} />}</Route>
      <Route path="/requester/mawasim">{() => <RequesterRoute component={MawasimPortal} />}</Route>
      <Route path="/mawasim/requests/:seasonId/:requestId/print">{() => <ProtectedRoute><MawasimWorkOrderPrint /></ProtectedRoute>}</Route>
      <Route path="/mawasim/assignments">{() => <ProtectedRoute><MawasimAssignmentsPage /></ProtectedRoute>}</Route>
      <Route path={`${MAWASIM_ASSIGN_WORK_ORDERS_PATH}/:seasonId`}>{() => <ProtectedRoute><MawasimAssignOrdersPage /></ProtectedRoute>}</Route>
      <Route path={MAWASIM_WORK_ORDER_GROUPS_PATH}>{() => <ProtectedRoute><MawasimWorkOrderGroupsPage /></ProtectedRoute>}</Route>
      <Route path="/mawasim/requests/:seasonId/:requestId/orders">{() => <ProtectedRoute><MawasimWorkOrderBatch /></ProtectedRoute>}</Route>
      <Route path="/mawasim/requests/:seasonId/:requestId">{() => <ProtectedRoute><MawasimRequestDetailsPage /></ProtectedRoute>}</Route>
      <Route path="/mawasim/settings/:seasonId?">{() => <ProtectedRoute><MawasimSettingsPage /></ProtectedRoute>}</Route>
      <Route path="/mawasim">{() => <ProtectedRoute><MawasimStaff /></ProtectedRoute>}</Route>
      <Route path="/requester/evaluations">{() => <RequesterRoute component={RequesterEvaluations} />}</Route>
      <Route path="/my-requests">
        {() => (
          <ProtectedRoute allowedRoles={["service_requester", "field_team", "quick_response", "projects_office", "super_admin", "system_admin"]}>
            <MyRequestsWrapper />
          </ProtectedRoute>
        )}
      </Route>
      
      {/* المساجد - الصفحات الإدارية وصفحات المستفيد */}
      <Route path="/mosques">{() => <AdminRoute component={Mosques} />}</Route>
      <Route path="/mosques/map">{() => <AdminRoute component={MosquesMap} />}</Route>
      <Route path="/mosques/new" component={MosqueForm} />
      <Route path="/requester/mosques/new">{() => <RequesterRoute component={RequesterMosqueForm} />}</Route>
      <Route path="/requester/mosques/:id">{() => <RequesterRoute component={RequesterMosqueDetails} />}</Route>
      <Route path="/mosques/:id" component={MosqueDetailsWrapper} />
      <Route path="/mosques/:id/edit" component={MosqueForm} />
      <Route path="/mosques/:id/edit-imam">{params => <AdminRoute component={() => <EditImam params={params} />} />}</Route>
      <Route path="/my-mosques">{() => <RequesterRoute component={MyMosques} />}</Route>
      
      {/* صفحة تقييم رضا المستفيد (مخصصة لطالب الخدمة أو عامة عبر الرابط) */}
      <Route path="/evaluation" component={PublicEvaluation} />
      <Route path="/requests/:requestId/evaluation" component={RequestEvaluation} />
      <Route path="/requester/requests/:requestId/evaluation" component={RequestEvaluation} />
      
      {/* الطلبات - الصفحات الإدارية */}
      <Route path="/requests">{() => <AdminRoute component={Requests} />}</Route>
      <Route path="/requests/new">{() => <AdminRoute component={RequestForm} />}</Route>
      <Route path="/requests/seasonal">{() => <AdminRoute component={SeasonalRequestCreate} />}</Route>
      <Route path="/requests/quick-create">{() => <AdminRoute component={QuickRequestCreate} />}</Route>
      <Route path="/requests/:id/edit">{() => <AdminRoute component={RequestForm} />}</Route>
      <Route path="/requests/:id" component={RequestDetails} />
      <Route path="/requests/:id/sedana-evaluation" component={SedanaEvaluationPage} />
      <Route path="/requester/requests/:id/sedana-evaluation" component={SedanaEvaluationPage} />
      <Route path="/requests/:id/procurement" component={SedanaProcurementPage} />
      <Route path="/requester/requests/:id/procurement" component={SedanaProcurementPage} />
      <Route path="/requests/:id/sedana-csr" component={SedanaCsrLetterPrint} />
      <Route path="/requests/:id/csr-letter" component={SedanaCsrLetterPrint} />
      <Route path="/requester/requests/:id/sedana-csr" component={SedanaCsrLetterPrint} />
      <Route path="/requester/requests/:id/csr-letter" component={SedanaCsrLetterPrint} />
      <Route path="/requests/:id/sedana-po" component={SedanaPurchaseOrderPrint} />
      <Route path="/requests/:id/purchase-order" component={SedanaPurchaseOrderPrint} />
      <Route path="/requester/requests/:id/sedana-po" component={SedanaPurchaseOrderPrint} />
      <Route path="/requester/requests/:id/purchase-order" component={SedanaPurchaseOrderPrint} />
      {/* المستودع الافتراضي والتنفيذ وأوامر التسليم لبرنامج سدانة */}
      <Route path="/sedana-warehouse">{() => <AdminRoute component={SedanaExecutionPage} />}</Route>
      <Route path="/sedana-execution">{() => <AdminRoute component={SedanaExecutionPage} />}</Route>
      <Route path="/requests/:id/sedana-execution" component={SedanaExecutionPage} />
      <Route path="/requester/requests/:id/sedana-execution" component={SedanaExecutionPage} />
      <Route path="/requests/:id/sedana-inward/new" component={NewSedanaInwardOrderPage} />
      <Route path="/requester/requests/:id/sedana-inward/new" component={NewSedanaInwardOrderPage} />
      <Route path="/sedana-warehouse/inward/new">{() => <AdminRoute component={NewSedanaInwardOrderPage} />}</Route>
      <Route path="/requests/:id/sedana-outbound/new" component={NewSedanaOutboundOrderPage} />
      <Route path="/requester/requests/:id/sedana-outbound/new" component={NewSedanaOutboundOrderPage} />
      <Route path="/sedana-warehouse/outbound/new">{() => <AdminRoute component={NewSedanaOutboundOrderPage} />}</Route>
      <Route path="/requests/:id/sedana-delivery" component={SedanaDeliveryOrderPrint} />
      <Route path="/requests/:id/delivery-order" component={SedanaDeliveryOrderPrint} />
      <Route path="/requester/requests/:id/sedana-delivery" component={SedanaDeliveryOrderPrint} />
      <Route path="/sedana-bulk-purchasing">{() => <AdminRoute component={SedanaBulkPurchasingPage} />}</Route>
      <Route path="/requests/:requestId/field-inspection">{() => <AdminRoute component={FieldInspectionForm} />}</Route>
      <Route path="/requests/:requestId/quick-response">{() => <AdminRoute component={QuickResponseReportForm} />}</Route>
      <Route path="/requests/:requestId/assign-final-report">{() => <AdminRoute component={AssignFinalReport} />}</Route>
      {/* طباعة تقارير الطلبات الرسمية A4 */}
      <Route path="/requests/:id/field-visit-report/print" component={FieldVisitReportPrint} />
      <Route path="/requests/:id/quick-response-report/print" component={QuickResponseReportPrint} />
      <Route path="/requests/:id/quick-request-report/print" component={QuickRequestReportPrint} />
      <Route path="/field-visit-reports/:id/print" component={FieldVisitReportPrint} />
      <Route path="/quick-response-reports/:id/print" component={QuickResponseReportPrint} />
      <Route path="/quick-request-reports/:id/print" component={QuickRequestReportPrint} />
      <Route path="/field-visits">{() => <AdminRoute component={() => <Requests initialStage="field_visit" />} />}</Route>
      <Route path="/field-visits/calendar">{() => <AdminRoute component={FieldVisitsCalendar} />}</Route>
      <Route path="/field-visits/schedule/:requestId">{() => <AdminRoute component={FieldVisitSchedule} />}</Route>
      <Route path="/field-visits/report/:requestId">{() => <AdminRoute component={FieldInspectionForm} />}</Route>
      <Route path="/requester/requests/:id">{() => <RequesterRoute component={RequestDetails} />}</Route>
      <Route path="/requester/requests/:requestId/evaluation" component={RequestEvaluation} />
      <Route path="/beneficiary-satisfaction">{() => <AdminRoute component={BeneficiarySatisfaction} />}</Route>
      
      {/* التصعيد الإداري ومتابعة التأخيرات */}
      <Route path="/escalation">{() => <AdminRoute component={Escalation} />}</Route>
      <Route path="/admin-escalation">{() => <AdminRoute component={Escalation} />}</Route>
      
      {/* النموذج الديناميكي - طلب خدمة موحد */}
      <Route path="/request-form-dynamic">{() => <DynamicServiceRequestForm />}</Route>      
      {/* إدارة المستخدمين (المستخدمين والأدوار) - واجهة موحدة */}
      <Route path="/staff">{() => <AdminRoute component={StaffManagement} />}</Route>
      <Route path="/users">{() => <AdminRoute component={StaffManagement} />}</Route>
      <Route path="/roles">{() => <AdminRoute component={StaffManagement} />}</Route>
      <Route path="/job-positions">{() => <AdminRoute component={JobPositions} />}</Route>
      <Route path="/requester-approvals">{() => <AdminRoute component={RequesterApprovals} />}</Route>
      <Route path="/requester-approvals/:id">{params => <AdminRoute component={() => <RequesterApprovalDetails params={params} />} />}</Route>
      <Route path="/users/:id">{() => <AdminRoute component={UserDetails} />}</Route>
      <Route path="/users/:id/edit">{() => <AdminRoute component={UserEdit} />}</Route>
      
      {/* المشاريع - إدارية */}
      <Route path="/projects">{() => <AdminRoute component={Projects} />}</Route>
      <Route path="/projects/new">{() => <AdminRoute component={NewMultiMosqueProjectPage} />}</Route>
      <Route path="/projects/:id/invoices/new">{params => <AdminRoute component={() => <NewMilestoneRequest params={params} />} />}</Route>
      <Route path="/projects/:id/milestones/new">{params => <AdminRoute component={() => <NewMilestoneRequest params={params} />} />}</Route>
      <Route path="/projects/:id">{() => <AdminRoute component={ProjectDetailsPage} />}</Route>
      <Route path="/project/:id">{() => <AdminRoute component={ProjectDetailsPage} />}</Route>
      <Route path="/project-management">{() => <AdminRoute component={ProjectManagement} />}</Route>
      <Route path="/project-reports">{() => <AdminRoute component={ProjectReportsHubPage} />}</Route>
      <Route path="/project-reports/new">{() => <AdminRoute component={NewProjectReportPage} />}</Route>
      <Route path="/project-reports/:id/print">{() => <AdminRoute component={ProjectReportPrintPage} />}</Route>
      <Route path="/project-reports/:id/pdf">{() => <AdminRoute component={ProjectReportPrintPage} />}</Route>
      <Route path="/project-reports/follow-up">{() => <AdminRoute component={FollowUpReportPage} />}</Route>
      <Route path="/project-reports/semi-monthly">{() => <LegacyProjectReport component={SemiMonthlyReportPage} />}</Route>
      <Route path="/project-reports/monthly">{() => <LegacyProjectReport component={MonthlyReportPage} />}</Route>
      <Route path="/project-reports/quarterly">{() => <LegacyProjectReport component={QuarterlyReportPage} />}</Route>
      <Route path="/project-reports/visit">{() => <AdminRoute component={VisitReportPage} />}</Route>
      
      {/* صفحات أخرى - إدارية */}
      <Route path="/partners">{() => <AdminRoute component={Partners} />}</Route>
      <Route path="/branding">{() => <AdminRoute component={Branding} />}</Route>
      <Route path="/settings">{() => <AdminRoute component={Settings} />}</Route>
      <Route path="/settings/home-banner">{() => <AdminRoute component={HomeBannerSettings} />}</Route>
      <Route path="/profile" component={Profile} />
      <Route path="/notifications" component={Notifications} />
      <Route path="/reports">{() => <AdminRoute component={Reports} />}</Route>
      <Route path="/pending-reports">{() => <AdminRoute component={PendingReports} />}</Route>
      <Route path="/analytics-hub">{() => <AdminRoute component={AnalyticsHub} />}</Route>
      <Route path="/statistics-hub">{() => <AdminRoute component={AnalyticsHub} />}</Route>
      
      {/* الموردين - إدارية */}
      <Route path="/supplier-registration" component={ModernSupplierRegistration} />
      <Route path="/supplier/join" component={ModernSupplierRegistration} />
      <Route path="/supplier/register" component={SupplierRegistration} />
      <Route path="/supplier/dashboard" component={RequesterDashboard} />
      <Route path="/suppliers">{() => <AdminRoute component={SuppliersManagement} />}</Route>
      <Route path="/suppliers/:id">{() => <AdminRoute component={SupplierDetails} />}</Route>
      <Route path="/suppliers/:id/edit">{() => <AdminRoute component={EditSupplier} />}</Route>
      <Route path="/suppliers/new">{() => <AdminRoute component={AddSupplier} />}</Route>
      <Route path="/organization-settings">{() => <AdminRoute component={OrganizationSettings} />}</Route>
      <Route path="/contracts">{() => <AdminRoute component={ContractsList} />}</Route>
      <Route path="/contracts/new">{() => <AdminRoute component={ContractForm} />}</Route>
      <Route path="/contracts/new/:projectId">{() => <AdminRoute component={ContractForm} />}</Route>
      <Route path="/contracts/new/request/:requestId">{() => <AdminRoute component={ContractForm} />}</Route>
      <Route path="/contracts/:id/edit">{() => <AdminRoute component={ContractForm} />}</Route>
      <Route path="/contracts/:id/preview">{() => <AdminRoute component={ContractPreview} />}</Route>
      <Route path="/contracts/:id/print">{() => <AdminRoute component={ContractPrint} />}</Route>
      <Route path="/contracts/:id">{() => <AdminRoute component={ContractPreview} />}</Route>
      <Route path="/contract-templates">{() => <AdminRoute component={ContractTemplates} />}</Route>
      <Route path="/contract-templates/:id/preview">{() => <AdminRoute component={TemplatePreview} />}</Route>
      <Route path="/contract-templates/:id/print">{() => <AdminRoute component={TemplatePrint} />}</Route>
      
      {/* أوامر الشراء والخطاب المجتمعي والمراجعة الموحدة */}
      <Route path="/orders-and-letters">{() => <AdminRoute component={OrdersAndLettersReview} />}</Route>
      <Route path="/orders-and-letters/:requestId">{() => <AdminRoute component={OrdersAndLettersReview} />}</Route>
      <Route path="/financial-officer">{() => <AdminRoute component={OrdersAndLettersReview} />}</Route>
      <Route path="/financial-tasks">{() => <AdminRoute component={OrdersAndLettersReview} />}</Route>
      <Route path="/purchase-orders/new">{() => <AdminRoute component={CreatePurchaseOrderPage} />}</Route>
      <Route path="/requests/:id/new-purchase-order">{() => <AdminRoute component={CreatePurchaseOrderPage} />}</Route>
      <Route path="/purchase-orders">{() => <AdminRoute component={PurchaseOrdersList} />}</Route>
      <Route path="/csr-letters/new">{() => <AdminRoute component={CreateCsrLetterPage} />}</Route>
      <Route path="/requests/:id/new-csr-letter">{() => <AdminRoute component={CreateCsrLetterPage} />}</Route>
      <Route path="/csr-letters">{() => <AdminRoute component={CsrLettersList} />}</Route>
      
      {/* التقييم المالي - إدارية */}
      <Route path="/boq">{() => <AdminRoute component={BOQ} />}</Route>
      <Route path="/boq-preparations">{() => <AdminRoute component={BOQ} />}</Route>
      <Route path="/boq-preparations/:requestId">{() => <AdminRoute component={BOQ} />}</Route>
      <Route path="/boq/:requestId">{() => <AdminRoute component={BOQ} />}</Route>
      <Route path="/quotations">{() => <AdminRoute component={Quotations} />}</Route>
      <Route path="/sedana-quotations">{() => <AdminRoute component={SedanaQuotations} />}</Route>
      <Route path="/sedana-quotations/:requestId">{() => <AdminRoute component={SedanaQuotations} />}</Route>
      <Route path="/financial-approval">{() => <AdminRoute component={FinancialApproval} />}</Route>
      
      {/* إدارة التصنيفات - إدارية */}
      <Route path="/categories">{() => <AdminRoute component={CategoriesManagement} />}</Route>
      
      {/* طلبات الصرف - إدارية */}
      <Route path="/financial-dashboard">{() => <Redirect to="/analytics-hub?tab=financial-dash" />}</Route>
      <Route path="/disbursements">{() => <AdminRoute component={DisbursementRequests} />}</Route>
      <Route path="/disbursement-requests">{() => <AdminRoute component={DisbursementRequests} />}</Route>
      <Route path="/disbursements/new">{() => <AdminRoute component={NewDisbursementRequest} />}</Route>
      <Route path="/disbursements/new-linked">{() => <AdminRoute component={NewLinkedDisbursementRequest} />}</Route>
      <Route path="/disbursements/requests/:id/edit">{() => <AdminRoute component={EditLinkedDisbursementRequest} />}</Route>
      <Route path="/disbursements/new/:projectId">{() => <AdminRoute component={NewDisbursementRequest} />}</Route>
      <Route path="/disbursements/new/contract/:contractId">{() => <AdminRoute component={NewDisbursementRequest} />}</Route>
      <Route path="/payments/edit/:id">{() => <AdminRoute component={EditPaymentPage} />}</Route>
      <Route path="/milestones/new">{() => <AdminRoute component={NewMilestoneRequest} />}</Route>
      <Route path="/milestones/new/:projectId">{() => <AdminRoute component={NewMilestoneRequest} />}</Route>
      <Route path="/milestones/edit/:id">{() => <AdminRoute component={EditMilestonePage} />}</Route>
      
      {/* أوامر الصرف - إدارية */}
      <Route path="/disbursement-orders">{() => <AdminRoute component={DisbursementOrders} />}</Route>
      <Route path="/disbursement-orders/new-direct">{() => <AdminRoute component={NewDirectDisbursementOrder} />}</Route>
      <Route path="/disbursement-orders/new/:requestId">{() => <AdminRoute component={NewDisbursementOrder} />}</Route>
      <Route path="/disbursement-orders/:id/print">{() => <AdminRoute component={DisbursementOrderPrint} />}</Route>
      <Route path="/disbursement-orders/:id">{() => <AdminRoute component={DisbursementOrderDetails} />}</Route>
      <Route path="/disbursements/orders/new/:requestId">{() => <AdminRoute component={NewDisbursementOrder} />}</Route>
      <Route path="/disbursements/orders/:id/print">{() => <AdminRoute component={DisbursementOrderPrint} />}</Route>
      <Route path="/disbursements/requests/:id/print">{() => <AdminRoute component={DisbursementRequestPrint} />}</Route>
      <Route path="/disbursements/requests/:id">{() => <AdminRoute component={DisbursementRequestPrint} />}</Route>
      <Route path="/receipt-vouchers">{() => <AdminRoute component={ReceiptVouchers} />}</Route>
      <Route path="/fund/movements">{() => <AdminRoute component={FundPage} />}</Route>
      <Route path="/fund">{() => <AdminRoute component={FundPage} />}</Route>
      <Route path="/fund/transfers/new">{() => <AdminRoute component={NewFundTransferPage} />}</Route>
      <Route path="/receipt-vouchers/new">{() => <AdminRoute component={NewReceiptVoucherPage} />}</Route>
      <Route path="/receipt-vouchers/:id/print">{() => <AdminRoute component={ReceiptVoucherPrint} />}</Route>
      <Route path="/receipt-vouchers/:id">{() => <AdminRoute component={ReceiptVoucherPrint} />}</Route>
      
      {/* العهد المالية - طلبات صرف عهدة مالية */}
      <Route path="/custody-requests">{() => <AdminRoute component={CustodyRequests} />}</Route>
      <Route path="/custody-requests/new">{() => <AdminRoute component={NewCustodyRequest} />}</Route>
      <Route path="/custody-requests/:id/print">{() => <AdminRoute component={CustodyRequestPrint} />}</Route>
      <Route path="/custody-requests/:id">{() => <AdminRoute component={CustodyRequestPrint} />}</Route>
      
      {/* تقارير الإنجاز والمستخلصات - إدارية */}
      <Route path="/progress-reports">{() => <AdminRoute component={ProgressReports} />}</Route>
      <Route path="/progress-invoices">{() => <AdminRoute component={ProgressReports} />}</Route>
      <Route path="/progress-reports/:id/print">{() => <AdminRoute component={ProgressReportPrint} />}</Route>
      
      {/* الاستلامات - إدارية */}
      <Route path="/handovers">{() => <AdminRoute component={Handovers} />}</Route>
      <Route path="/final-report/new">{() => <AdminRoute component={FinalReportForm} />}</Route>
      <Route path="/final-report/:reportId" component={FinalReportView} />
      <Route path="/kpi-dashboard">{() => <Redirect to="/analytics-hub?tab=kpi" />}</Route>
      
      {/* التقرير المالي - إدارية */}
      <Route path="/financial-report">{() => <AdminRoute component={FinancialReport} />}</Route>
      <Route path="/financial-reports">{() => <AdminRoute component={FinancialReport} />}</Route>
      
      {/* إعدادات المراحل - إدارية */}
      <Route path="/stage-settings">{() => <AdminRoute component={StageSettings} />}</Route>
      <Route path="/action-settings">{() => <AdminRoute component={ActionSettings} />}</Route>
      
      {/* إدارة الأدوار والصلاحيات - إدارية */}
      <Route path="/staff/roles/:id">{() => <AdminRoute component={RolePermissions} />}</Route>
      <Route path="/roles/:id" component={RoleEdit} />
      <Route path="/roles/:id/edit" component={RoleEdit} />
      <Route path="/users/:id/permissions">{() => <AdminRoute component={UserPermissions} />}</Route>
      <Route path={RUNTIME_LOG_PATH}>{() => (
        <ProtectedRoute>
          <Suspense fallback={<div role="status" className="p-6 text-center text-sm text-muted-foreground">جارٍ تحميل سجل النظام…</div>}>
            <RuntimeLogs />
          </Suspense>
        </ProtectedRoute>
      )}</Route>
      <Route path="/permissions-audit">{() => <AdminRoute component={PermissionsAuditLog} />}</Route>
      <Route path="/program-customization">{() => <AdminRoute component={ProgramCustomization} />}</Route>
      <Route path="/forms-customization">{() => <AdminRoute component={FormsCustomization} />}</Route>
      <Route path="/forms-customization/evaluation">{() => <AdminRoute component={FormsCustomizationEvaluation} />}</Route>
      <Route path="/forms-customization/services">{() => <AdminRoute component={FormsCustomizationServices} />}</Route>
      <Route path="/forms-customization/services/:serviceId">{() => <AdminRoute component={FormsCustomizationServiceDetail} />}</Route>
      <Route path="/forms-customization/registration">{() => <AdminRoute component={FormsCustomizationRegistration} />}</Route>
      <Route path="/forms-customization/registration/:formId">{() => <AdminRoute component={FormsCustomizationRegistrationDetail} />}</Route>
      <Route path="/forms-customization/dashboard">{() => <AdminRoute component={FormsCustomizationDashboard} />}</Route>
      <Route path="/forms-customization/analytics">{() => <AdminRoute component={FormsCustomizationAnalytics} />}</Route>
      <Route path="/forms-customization/option-2">{() => <AdminRoute component={FormsCustomizationOption2} />}</Route>
      <Route path="/forms-customization/escalation">{() => <AdminRoute component={FormsCustomizationEscalation} />}</Route>
      <Route path="/notifications/customization">{() => <AdminRoute component={NotificationCustomization} />}</Route>
      <Route path="/notifications/center">{() => <AdminRoute component={NotificationCenter} />}</Route>
      <Route path="/notification-center">{() => <AdminRoute component={NotificationCenter} />}</Route>
      <Route path="/support">
        {() => (
          <ProtectedRoute>
            <SupportTickets />
          </ProtectedRoute>
        )}
      </Route>

      {/* صفحة 404 */}
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
    </PermissionRouteGuard>
  );
}

function LegacyProjectReport({ component }: { component: typeof SemiMonthlyReportPage }) {
  const search = useSearch();
  return Number(new URLSearchParams(search).get("editId")) > 0
    ? <AdminRoute component={component} />
    : <Redirect to="/project-reports/follow-up" />;
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light" switchable={true}>
        <TooltipProvider>
          <BrandColorApplier />
          <SuspensionNotifier />
          <Toaster />
          <DocumentTitleProvider>
            <div className="siraj-workspace">
              <Router />
              <RequesterRex />
            </div>
          </DocumentTitleProvider>
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
