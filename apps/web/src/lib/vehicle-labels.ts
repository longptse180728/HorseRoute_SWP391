export const vehicleNames={LIGHT:'Xe nhẹ · 2 ngựa',MEDIUM:'Xe trung · 6 ngựa',HEAVY:'Xe nặng · 9 ngựa'};
export const vehicleOptions = [
{capacity:2,vehicleClass:'LIGHT',label:vehicleNames.LIGHT},
{capacity:4,vehicleClass:'MEDIUM',label:'Xe trung · 4 ngựa'},
{capacity:6,vehicleClass:'MEDIUM',label:vehicleNames.MEDIUM},
{capacity:9,vehicleClass:'HEAVY',label:vehicleNames.HEAVY},
] as const;
export function vehicleLabel(b:{vehicleClass?:string;vehicleCapacity?:number}|null|undefined){return vehicleOptions.find(v=>v.vehicleClass===b?.vehicleClass&&v.capacity===b?.vehicleCapacity)?.label||vehicleNames[b?.vehicleClass as keyof typeof vehicleNames]||'Chưa chọn';}
