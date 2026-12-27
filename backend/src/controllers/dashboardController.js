import { getOrganizationDashboard } from '../services/dashboardService.js';

export async function getDashboardController(req, res, next) {
  try {
    const dashboard = await getOrganizationDashboard(req.auth.organizationId);
    res.status(200).json({ success: true, data: dashboard });
  } catch (err) {
    next(err);
  }
}
