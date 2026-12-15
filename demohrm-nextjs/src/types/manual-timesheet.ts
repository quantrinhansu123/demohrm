export type ManualEntry = {
  worker_id: number;
  work_date: string;
  hours: number | null;
  shift_type: "day" | "night";
  absent: boolean;
};

export type ManualWorker = {
  id: number;
  name: string;
  company: string;
  recruiter: string;
  status: string;
};

export type ManualBoard = { workers: ManualWorker[]; rows: ManualEntry[] };
