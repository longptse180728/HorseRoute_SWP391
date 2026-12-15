import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useAuth } from '../../../features/auth/hooks/useAuth';
import { getTripPlanOptions, type ResourceWindow } from '../api/trips.api';
import { tripQueryKeys } from '../constants/trip-query-keys';
export function useTripPlanOptionsQuery(tripId:string|undefined, window?:ResourceWindow, routeRevision?:number) { const {account}=useAuth(); return useQuery({queryKey:[...tripQueryKeys.planOptions(account?.id,tripId||''),window,routeRevision],placeholderData:keepPreviousData,queryFn:({signal})=>getTripPlanOptions(tripId!,signal,window),enabled:!!tripId&&account?.role==='COORDINATOR'}); }
