import { cache } from "react";
import { getClinicPublicInfo } from "@/lib/clinic-public";

export const getClinicPublicInfoForRender = cache(getClinicPublicInfo);
