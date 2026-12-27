export type CrusherNumber = 1 | 2 | 3;

export interface CrushingRecord {
  id: string;
  crushingDate: string;
  crusherNumber: CrusherNumber | null;
  customerName: string;
  quantity: number;
  type: string;
  masterName: string;
  weights: number[];
  totalPulpWeight: number;
  wasteWeight: number;
  netUsableWeight: number;
  deliveryDate: string;
  deliveryTime: string;
  receivedBy: string;
  notes: [string, string, string];
  createdAt: string;
  updatedAt?: string;
  receiptNumber?: string;
  deletedAt?: string;
}

export interface CrushingFormValues {
  crushingDate: string;
  crusherNumber: string;
  customerName: string;
  quantity: string;
  type: string;
  customType: string;
  masterName: string;
  weights: string[];
  wasteWeight: string;
  deliveryDate: string;
  deliveryTime: string;
  receivedBy: string;
  notes: [string, string, string];
}
