export type ManualEntry = {
  period_id: number;
  work_date: string;
  hours: number | null;
  shift_type: "day" | "night";
  absent: boolean;
};

export type ManualWorker = {
  id: number;
  workerId: number;
  name: string;
  company: string;
  recruiter: string;
  status: string;
  recruiterId: number | null;
  employmentType: string;
  startDate: string;
  endDate: string | null;
  lockStart: boolean;
  lockEnd: boolean;
  kpiExcluded?: boolean;
  houseGrade?: string;
};

export type ManualBoard = { workers: ManualWorker[]; rows: ManualEntry[] };
