export interface Franchise {
  code: string;
  name: string;
  color: string;
}

export const FRANCHISES: Franchise[] = [
  { code: 'CSK', name: 'Chennai Super Kings', color: '#F9CD05' },
  { code: 'MI', name: 'Mumbai Indians', color: '#004BA0' },
  { code: 'RCB', name: 'Royal Challengers Bengaluru', color: '#D11D26' },
  { code: 'KKR', name: 'Kolkata Knight Riders', color: '#3A225D' },
  { code: 'SRH', name: 'Sunrisers Hyderabad', color: '#F26522' },
  { code: 'RR', name: 'Rajasthan Royals', color: '#EA1A85' },
  { code: 'DC', name: 'Delhi Capitals', color: '#17479E' },
  { code: 'PBKS', name: 'Punjab Kings', color: '#DD1F2D' },
  { code: 'GT', name: 'Gujarat Titans', color: '#1B2133' },
  { code: 'LSG', name: 'Lucknow Super Giants', color: '#00A7E1' },
];

export function franchiseByCode(code: string | null): Franchise | undefined {
  return FRANCHISES.find((f) => f.code === code);
}
