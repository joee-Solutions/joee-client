"use client";

import PatientStepper from '@/components/Org/Patients/PatientStepper'
import React, { useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'

export default function EditPatientPage() {
  const params = useParams();
  // The route is [tenant], so the param is 'tenant', not 'org'
  const tenant = params?.tenant as string || '';
  const patientDetail = params?.patientDetail as string || '';
  const router = useRouter();
  
  const onSaveComplete = useCallback(() => {
    router.push(`/${tenant}/dashboard/patients/${patientDetail}`);
  }, [router, tenant, patientDetail]);
  
  return (
    <PatientStepper
      slug={tenant}
      patientId={patientDetail ? Number(patientDetail) : null}
      onSaveComplete={onSaveComplete}
    />
  )
}

