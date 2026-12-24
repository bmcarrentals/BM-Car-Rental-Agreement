import { jsonResponse } from '../../_lib/auth';
import { toCustomerVerifiedAgreement } from '../../_lib/agreements';
import { requireCustomerSession } from '../../_lib/security';
import type { AgreementRow, CustomerAccessLinkRow, PagesFunctionContext } from '../../_lib/types';

export const onRequestGet = async (context: PagesFunctionContext): Promise<Response> => {
  const auth = await requireCustomerSession(context.request, context.env);
  if (!auth.ok) return auth.response;

  try {
    const [agreementRow, linkRow] = await Promise.all([
      context.env.DB.prepare('SELECT * FROM agreements WHERE id = ? LIMIT 1')
        .bind(auth.session.agreement_id)
        .first<AgreementRow>(),
      context.env.DB.prepare('SELECT * FROM customer_access_links WHERE id = ? LIMIT 1')
        .bind(auth.session.access_link_id)
        .first<CustomerAccessLinkRow>(),
    ]);

    if (!agreementRow || !linkRow) {
      return jsonResponse({ error: 'Agreement not found.' }, 404);
    }

    return jsonResponse({
      agreement: toCustomerVerifiedAgreement(agreementRow, linkRow),
      canSign: !linkRow.signed_at && linkRow.status === 'active',
    });
  } catch (err) {
    console.error('customer agreement fetch error:', err);
    return jsonResponse({ error: 'Could not load agreement.' }, 500);
  }
};
