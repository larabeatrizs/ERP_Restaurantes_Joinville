import type { WithdrawalAllocation, WithdrawalAllocationInput, WithdrawalInput, WithdrawalReview, Withdrawal, WithdrawalPanel, WithdrawalMeal } from '@erp/contracts';
import type { StockRuntimeEnv } from './stock-repository.ts';
export interface WithdrawalRepository {
 read(unit:string):Promise<WithdrawalPanel>;
 register(unit:string,input:WithdrawalInput):Promise<Withdrawal>;
 review(unit:string,id:string,input:WithdrawalReview):Promise<Withdrawal>;
 allocation?(unit: string, item: string, input?: WithdrawalAllocationInput): Promise<WithdrawalAllocation>;
 allocationMeals?(unit: string, item: string, date: string): Promise<WithdrawalMeal[]>;
}
export type WithdrawalFactory=(env:StockRuntimeEnv,token:string)=>{authenticate():Promise<void>;repository:WithdrawalRepository};
