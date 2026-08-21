"use client";

import PatientStepper from '@/components/Org/Patients/PatientStepper'
import React, { useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'

export default function AddPatientPage() {
  const params = useParams();
  // The route is [tenant], so the param is 'tenant', not 'org'
  const tenant = params?.tenant as string || '';
  const router = useRouter();

  const onSaveComplete = useCallback(() => {
    router.push(`/${tenant}/dashboard/patients`);
  }, [router, tenant]);
  
  return (
    <PatientStepper slug={tenant} onSaveComplete={onSaveComplete} />
  )
}   