import {
  appendClearSessionCookies,
  countStaffUsers,
  extractAllSessionTokens,
  getAuthenticatedStaff,
  hasEnvBootstrapAdmin,
  jsonResponse,
} from '../../_lib/auth';
import { resolveEmailConfig } from '../../_lib/email';
import { getOrInitAppSettings } from '../../_lib/security';
import type { PagesFunctionContext } from '../../_lib/types';

export const onRequestGet = async (context: PagesFunctionContext): Promise<Response> => {
  try {
    const user = await getAuthenticatedStaff(context.request, context.env);
    const settings = await getOrInitAppSettings(context.env);
    const emailConfigured = Boolean(resolveEmailConfig(context.env));

    if (user) {
      return jsonResponse({
        authenticated: true,
        setupRequired: false,
        user,
        emailConfigured,
        company: {
          name: settings.company_name,
          nameAr: settings.company_name_ar,
          phone: settings.company_phone,
          defaultLanguage: settings.default_language,
        },
      });
    }

    const count = await countStaffUsers(context.env);
    const hasBootstrap = hasEnvBootstrapAdmin(context.env);
    const notConfigured = count === 0 && !hasBootstrap;
    const res = jsonResponse({
      authenticated: false,
      setupRequired: false,
      passwordNotConfigured: notConfigured,
      emailConfigured,
      user: null,
      company: {
        name: settings.company_name,
        nameAr: settings.company_name_ar,
        phone: settings.company_phone,
        defaultLanguage: settings.default_language,
      },
    });
    if (extractAllSessionTokens(context.request).tokens.length > 0) {
      return appendClearSessionCookies(res, context.request);
    }
    return res;
  } catch (err) {
    console.error('auth status error:', err);
    return jsonResponse({ error: 'Database not initialized. Run D1 migrations first.' }, 500);
  }
};
