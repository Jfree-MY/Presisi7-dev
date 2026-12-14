import { createContext, useContext, useEffect, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { getSupabase, isSupabaseConfigured } from "../lib/supabase";
import {
  FALLBACK_BRANDING,
  applyBrandTheme,
  normalizeHex,
  type SchoolBranding,
} from "../lib/branding";

type BrandingValue = {
  branding: SchoolBranding;
  isLoading: boolean;
  isError: boolean;
};

const BrandingContext = createContext<BrandingValue>({
  branding: FALLBACK_BRANDING,
  isLoading: true,
  isError: false,
});

export function useSchoolBranding(): BrandingValue {
  return useContext(BrandingContext);
}

async function fetchBranding(): Promise<SchoolBranding> {
  const { data, error } = await getSupabase()
    .from("school_settings")
    .select("school_name,school_level,school_address,logo_url,theme_color")
    .eq("id", 1)
    .maybeSingle();

  if (error) throw error;
  if (!data) return FALLBACK_BRANDING;

  return {
    school_name: data.school_name?.trim() || FALLBACK_BRANDING.school_name,
    school_level: data.school_level || FALLBACK_BRANDING.school_level,
    school_address: data.school_address?.trim() || null,
    logo_url: data.logo_url?.trim() || null,
    theme_color: normalizeHex(data.theme_color) ?? FALLBACK_BRANDING.theme_color,
  };
}

export function BrandingProvider({ children }: { children: ReactNode }) {
  const query = useQuery({
    queryKey: ["school-branding"],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60_000,
    retry: 1,
    queryFn: fetchBranding,
  });

  const branding: SchoolBranding = {
    ...FALLBACK_BRANDING,
    ...query.data,
  };

  useEffect(() => {
    applyBrandTheme(branding.theme_color);
    document.title = `${branding.school_name} | Presisi7`;
  }, [branding.theme_color, branding.school_name]);

  return (
    <BrandingContext.Provider
      value={{
        branding,
        isLoading: query.isLoading,
        isError: query.isError,
      }}
    >
      {children}
    </BrandingContext.Provider>
  );
}
