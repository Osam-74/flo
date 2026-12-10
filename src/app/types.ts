export type TxType =
  | 'income'
  | 'expense'
  | 'salary'
  | 'transfer'
  | 'credit'
  | 'egg-collection'
  | 'feed-usage'
  | 'owner-fund'
  | 'fund-return';

export type Tab = 'dashboard' | 'ledger' | 'operations' | 'credit' | 'people' | 'report' | 'settings';
export type AppMode = 'locked' | 'master' | 'view';

export interface ColorDef {
  bg: string;
  text: string;
}

export interface Payment {
  amount: number;
  receiver: string;
  receiverName?: string;
  date: string;
  note: string;
}

export interface Person {
  id: string;
  name: string;
  role: string;
  color: string;
}

export interface ViewUser {
  personId: string;
  personName: string;
  pinHash: string;
}

export interface Transaction {
  id: string;
  type: TxType;
  amount: number;
  date: string;
  ts: number;
  person?: string;
  desc: string;
  cat?: string;
  note?: string;
  crates?: number;
  source?: string;
  receiver?: string;   // sale (income): who received the money. `person` is the source of truth; see saleReceiver()
  buyer?: string;
  transferFrom?: string;
  transferTo?: string;
  transferRef?: string;
  creditBuyer?: string;
  creditTotal?: number;
  creditPaid?: number;
  creditSeller?: string;
  creditReceiver?: string;
  creditReceiverName?: string;
  payments?: Payment[];
  seller?: string;
  sellerName?: string;
  ownerSender?: string;
  ownerReceiver?: string;
  ownerName?: string;
  frSender?: string;
  frReceiver?: string;
  employee?: string;
  employeeName?: string;
  salaryPaidBy?: string;
  isPickup?: boolean;
  // Tray inventory fields
  trayPacks?: number;          // set when expense cat === 'Tray Stock'
  trayPiecesPerPack?: number;  // set when expense cat === 'Tray Stock'
  eggPieces?: number;          // raw eggs collected in pieces (tray math is cumulative in dashboard)
  brokenEggs?: number;         // broken eggs logged separately (excluded from tray count, kept in report)
  // Feed inventory fields
  feedTons?: number;           // set when expense cat === 'Feed'
  feedBags?: number;           // set when expense cat === 'Feed'
}

export type LessonStatus = 'Open' | 'In progress' | 'Implemented' | 'Closed';

export interface OperationalLesson {
  id: string;
  date: string;
  area: string;
  priority: 'Low' | 'Medium' | 'High';
  description: string;
  cause: string;
  resolution: string;
  preventable: 'Yes' | 'No' | 'Partly';
  preventionAction: string;
  owner: string;
  targetDate: string;
  status: LessonStatus;
  createdAt: number;
  updatedAt: number;
}

export interface VaccinationRecord {
  id: string;
  flock: string;
  vaccine: string;
  dueDate: string;
  administeredDate?: string;
  provider: string;
  dose: string;
  nextDueDate?: string;
  status: 'Scheduled' | 'Completed' | 'Overdue';
  notes: string;
  checklist?: Partial<Record<'requirementConfirmed' | 'supplierConfirmed' | 'reserved' | 'onSite', string>>;
  createdAt: number;
  updatedAt: number;
}

export interface LookAheadTask {
  id: string;
  date: string;
  task: string;
  category: 'Farm task' | 'Vaccination' | 'Operational follow-up';
  owner: string;
  priority: 'Low' | 'Medium' | 'High';
  status: 'Planned' | 'Done';
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export interface WeeklyFarmReport {
  id: string;
  farmer: string;
  weekOf: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}
