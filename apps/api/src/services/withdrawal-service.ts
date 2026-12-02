import type { WithdrawalAllocationInput,WithdrawalInput,WithdrawalReview } from '@erp/contracts';
import { ApiError } from '../errors.ts';
import type { WithdrawalRepository } from '../repositories/withdrawal-repository.ts';
export class WithdrawalService {
 private repository:WithdrawalRepository;
 constructor(repository:WithdrawalRepository){this.repository=repository;}
 read(unit:string){return this.repository.read(unit);}
 register(unit:string,input:WithdrawalInput){return this.repository.register(unit,input);}
 review(unit:string,id:string,input:WithdrawalReview){return this.repository.review(unit,id,input);}
 allocation(unit: string, item: string, input?: WithdrawalAllocationInput) {
  if (!this.repository.allocation) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Conciliação indisponível.');
  return this.repository.allocation(unit, item, input);
 }
 allocationMeals(unit: string, item: string, date: string) {
  if (!this.repository.allocationMeals) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Refeições indisponíveis.');
  return this.repository.allocationMeals(unit, item, date);
 }
}
