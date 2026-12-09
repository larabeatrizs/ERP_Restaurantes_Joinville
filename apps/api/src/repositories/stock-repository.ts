import type { AvailableProductList, ProductLinkInput, EntradaInput, ProductList, ProductQuery, ProductResult, ProdutoInput, ReceiptList, ReceiptResult, StockBalances, StockContext } from '@erp/contracts';
import type { StockAlerts, StockExpiry, StockLedger, StockLedgerQuery } from '@erp/contracts';
import type { StockLossReviewState, StockLossPanel, StockLossRegistration, StockLossRegistrationContext } from '@erp/contracts';

export interface StockRuntimeEnv { SUPABASE_URL?: string; SUPABASE_PUBLISHABLE_KEY?: string }
export interface StockRepository {
  openInventory?(unit: string, key: string, input: import('@erp/contracts').InventoryOpeningInput): Promise<import('@erp/contracts').InventoryOpened>;
  countInventory?(unit: string, id: string, input: import('@erp/contracts').InventoryCountInput | import('@erp/contracts').InventoryRefreshInput): Promise<import('@erp/contracts').InventoryCounted>;
  readInventory?(unit: string, id: string | null, offset: number): Promise<import('@erp/contracts').InventoryDetail | import('@erp/contracts').InventoryList>;
  approveInventory?(unit: string, id: string, revision: string): Promise<import('@erp/contracts').InventoryCounted>;
  inventoryIndicator?(unit: string, id: string, offset: number): Promise<import('@erp/contracts').InventoryIndicator>;
  dishIngredients?(unit: string, query: string): Promise<{ insumos: import('@erp/contracts').DishIngredientOption[] }>;
  searchDishes?(unit: string, query: import('@erp/contracts').DishSearchQuery): Promise<import('@erp/contracts').DishSearchPage>;
  createDishRecipe?(unit: string, input: import('@erp/contracts').DishRecipeInput): Promise<import('@erp/contracts').DishRecipe>;
  versionDishRecipe?(unit: string, id: string, input: import('@erp/contracts').DishRecipeVersionInput): Promise<import('@erp/contracts').DishRecipe>;
  dishRecipe?(unit: string, id: string, version?: string): Promise<import('@erp/contracts').DishRecipe>;
  menuGrade?(unit: string, period: import('@erp/contracts').MenuPeriod): Promise<import('@erp/contracts').MenuGrade>;
  createMenuDraft?(unit: string, input: import('@erp/contracts').MenuDraft): Promise<import('@erp/contracts').MenuDraftResult>;
  menuDrafts?(unit: string, cursor?: string): Promise<import('@erp/contracts').MenuDraftPage>;
  menuDraft?(unit: string, version: string): Promise<import('@erp/contracts').MenuDraftDetail>;
  publishMenu?(unit: string, version: string, input: import('@erp/contracts').MenuPublicationInput): Promise<import('@erp/contracts').MenuPublication>;
  menuForecast?(unit: string, version: string): Promise<import('@erp/contracts').MenuForecast>;
  menuForecastWithStock?(unit: string, version: string, margins?: true): Promise<import('@erp/contracts').MenuForecastWithStock>;
  menuCategoryMargin?(unit: string, category: string, input?: import('@erp/contracts').MenuCategoryMarginInput): Promise<import('@erp/contracts').MenuCategoryMargin>;
  menuForecastDetail?(unit: string, version: string, product: string, measure: string): Promise<import('@erp/contracts').MenuForecastDetail>;
  lotTrace?(unit: string, lot: string): Promise<import('@erp/contracts').StockLotTrace>;
  mealTrace?(unit: string, meal: import('@erp/contracts').MenuMeal): Promise<import('@erp/contracts').StockMealTrace>;
  publishedMenus?(unit: string, cursor?: string): Promise<import('@erp/contracts').PublishedMenuPage>;
  editMenuEstimates?(unit: string, version: string, changes: import('@erp/contracts').MenuEstimateChanges): Promise<import('@erp/contracts').MenuDraftDetail>;
  menuMealDishes?(unit: string, version: string, input: import('@erp/contracts').MenuMeal | import('@erp/contracts').MenuDishChange): Promise<import('@erp/contracts').MenuMealDishes>;
  stockPeriod?(unit: string, input: { mes: string } | import('@erp/contracts').StockPeriodChange): Promise<import('@erp/contracts').StockPeriod>;
  lossReport?(unit: string, query: import('@erp/contracts').StockLossReportQuery): Promise<import('@erp/contracts').StockLossReport>;
  registerLossBatch?(unit: string, input: import('@erp/contracts').StockLossBatchRegistration): Promise<{ ids: string[] }>;
  lossAttachment?(unit: string, id: string): Promise<import('@erp/contracts').StockLossAttachment>;
  lossConfiguration?(change?: import('@erp/contracts').LossConfigurationChange): Promise<import('@erp/contracts').LossConfiguration>;
  lossRegistrationContext?(unit: string): Promise<StockLossRegistrationContext>;
  registerLoss?(unit: string, input: StockLossRegistration): Promise<{ id: string }>;
  pendingLosses?(unit: string): Promise<StockLossPanel>;
  reviewLoss?(unit: string, id: string, decision: StockLossReviewState): Promise<{ id: string; estado: StockLossReviewState }>;
  importedProducts?(unit:string,query:Pick<ProductQuery,'q'|'offset'>):Promise<import('@erp/contracts').ImportedProducts>;
  completeImportedProduct?(unit:string,id:string,input:ProdutoInput):Promise<ProductResult>;
  context(unit: string): Promise<StockContext>;
  products(unit: string, query: ProductQuery): Promise<ProductList>;
  availableProducts(unit: string, query: Pick<ProductQuery, 'q' | 'offset'>): Promise<AvailableProductList>;
  linkProduct(unit: string, id: string, input: ProductLinkInput): Promise<ProductResult>;
  saveProduct(unit: string, input: ProdutoInput, id?: string, revision?: string): Promise<ProductResult>;
  setProductStatus(unit: string, id: string, revision: string, status: 'ATIVO' | 'INATIVO'): Promise<ProductResult>;
  deleteProduct(unit: string, id: string, revision: string): Promise<{ excluida: true }>;
  receipts(unit: string): Promise<ReceiptList>;
  createReceipt(unit: string, input: EntradaInput): Promise<ReceiptResult>;
  confirmReceipt(unit: string, id: string, key: string): Promise<ReceiptResult>;
  approveReceipt(unit: string, id: string, reason: string): Promise<ReceiptResult>;
  balances(unit: string): Promise<StockBalances>;
  ledger(unit: string, query: StockLedgerQuery): Promise<StockLedger>;
  expiry(unit: string): Promise<StockExpiry>;
  alerts(unit: string): Promise<StockAlerts>;
}
export interface StockSession { authenticate(): Promise<void>; repository: StockRepository }
export type StockSessionFactory = (env: StockRuntimeEnv, token: string) => StockSession;
