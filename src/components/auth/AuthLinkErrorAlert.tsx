import Link from "next/link";
import {
  authLinkRecoveryCopy,
  isAuthLinkErrorCode,
  type AuthLinkErrorCode,
} from "@/lib/auth/auth-link-errors";
import { ROUTES } from "@/lib/constants";

export function AuthLinkErrorAlert({
  error,
  forPartner = false,
}: {
  error?: string | null;
  forPartner?: boolean;
}) {
  if (!isAuthLinkErrorCode(error)) return null;
  const copy = authLinkRecoveryCopy(error as AuthLinkErrorCode, forPartner);
  const secondaryHref = forPartner ? ROUTES.loginForgotPassword : ROUTES.loginForgotPassword;
  const secondaryLabel = forPartner ? "Forgot password" : "Request a new password link";

  return (
    <div
      role="alert"
      className="mt-8 border border-red-700/40 bg-white px-4 py-4 font-sans text-sm text-red-700"
    >
      <p className="font-medium text-black">{copy.title}</p>
      <p className="mt-2 leading-relaxed text-gray-mid">{copy.body}</p>
      <p className="mt-3">
        <Link href={secondaryHref} className="text-black underline underline-offset-4">
          {secondaryLabel}
        </Link>
      </p>
    </div>
  );
}
