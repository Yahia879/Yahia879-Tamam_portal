import {
  MAWASIM_CREATE_DIRECT_DISBURSEMENTS_PERMISSION,
  MAWASIM_PERMISSIONS,
} from "@shared/mawasimPermissions";

export const mawasimPermissionCardActions = MAWASIM_PERMISSIONS.filter(
  permission => permission.id !== MAWASIM_CREATE_DIRECT_DISBURSEMENTS_PERMISSION
).map(permission => permission.action);

export const mawasimDirectOrderCardPermission = {
  id: MAWASIM_CREATE_DIRECT_DISBURSEMENTS_PERMISSION,
  nameAr: "إنشاء أمر صرف لبرنامج مواسم",
};
