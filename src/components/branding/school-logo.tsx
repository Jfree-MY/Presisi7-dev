import { useState } from "react";
import { schoolInitials, type SchoolBranding } from "../../lib/branding";

type Props = {
  branding: Pick<SchoolBranding, "school_name" | "logo_url">;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
};

/**
 * School crest with a text monogram fallback. The fallback is an honest
 * placeholder until an admin uploads the real logo, so the layout never breaks
 * and the login page never shows a broken image.
 */
export function SchoolLogo({ branding, size = "md", className }: Props) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const classes = ["school-logo", `school-logo-${size}`, className].filter(Boolean).join(" ");
  const showImage = Boolean(branding.logo_url) && failedUrl !== branding.logo_url;

  if (showImage) {
    return (
      <span className={classes}>
        <img
          src={branding.logo_url ?? ""}
          alt={`Logo ${branding.school_name}`}
          onError={() => setFailedUrl(branding.logo_url)}
        />
      </span>
    );
  }

  return (
    <span className={`${classes} school-logo-fallback`} aria-hidden="true">
      {schoolInitials(branding.school_name)}
    </span>
  );
}
