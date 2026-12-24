import { jsonResponse } from '../../_lib/auth';

// Legacy unverified signing endpoints are disabled to enforce 4-digit access code verification.
export const onRequestGet = async (): Promise<Response> => {
  return jsonResponse(
    {
      error: 'A 4-digit access code is required to access this agreement.',
      codeRequired: true,
    },
    403
  );
};

export const onRequestPost = async (): Promise<Response> => {
  return jsonResponse(
    {
      error: 'A 4-digit access code verification session is required before signing.',
      codeRequired: true,
    },
    403
  );
};
