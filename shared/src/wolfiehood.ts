export interface UserPublic {
    id: number;
    username: string;
    avatarUrl: string | null;
}

export interface Account extends UserPublic {
    email: string;
    sharePortfolio: boolean;
    cash: number;
}

export interface LoginRequest {
    email: string;
    password: string;
}

export interface RegisterRequest extends LoginRequest {
    username: string;
    passwordConfirmation: string;
    avatarDataUrl?: string;
}

export interface UpdateAccountRequest {
    username?: string;
    avatarDataUrl?: string | null;
    sharePortfolio?: boolean;
    currentPassword?: string;
    newPassword?: string;
    newPasswordConfirmation?: string;
}

export interface Page<T> {
    items: T[];
    page: number;
    pageSize: number;
    total: number;
}

export type StockType = 'STOCK' | 'ETF';
export type StockIndex = 'SP500' | 'DOW30' | 'NASDAQ';
export type SortOrder = 'asc' | 'desc';
export type StockSort = 'symbol' | 'name' | 'price' | 'dayChange' | 'volume';

export interface StockSummary {
    id: number;
    symbol: string;
    name: string;
    latestPrice: number | null;
    dayChange: number | null;
    dayChangePercent: number | null;
    volume: number | null;
}

export interface MarketOverview {
    asOfDate?: string;
    simulatedDataNotice: string;
    indexCards: {
        name: string;
        equalWeightValue: number;
        dayChange: number;
        advancers: number;
        decliners: number;
    }[];
    sectors: { sector: string; stockCount: number; dayChangePercent: number }[];
    topGainers: StockSummary[];
    topLosers: StockSummary[];
    mostActive: StockSummary[];
}

export interface Fundamentals {
    fiscalYear: number;
    currency: string;
    fiscalEnd: string;
    periodStart: string | null;
    filedAt: string | null;
    revenue: number | null;
    netIncome: number | null;
    eps: number | null;
    assets: number | null;
    liabilities: number | null;
    equity: number | null;
}

export interface StockDetail extends StockSummary {
    exchange: string | null;
    sector: string | null;
    type: StockType;
    indexes: StockIndex[];
    statistics: Record<string, number | null>;
    returns: Record<string, number | null>;
    fundamentals: Fundamentals | null;
    ratingSummary: {
        strongBuy: number;
        buy: number;
        hold: number;
        sell: number;
        strongSell: number;
        averageTargetPrice: number | null;
    };
}

export const RATINGS = ['STRONG_BUY', 'BUY', 'HOLD', 'SELL', 'STRONG_SELL'] as const;
export type Rating = typeof RATINGS[number];

export interface ListItemInput {
    stockId: number;
    rating: Rating;
    targetPrice?: number | null;
    note?: string | null;
    position: number;
}

export interface ListItem extends ListItemInput {
    id: number;
    symbol: string;
    name: string;
}

export interface ListSummary {
    id: number;
    title: string;
    owner: UserPublic;
    description: string | null;
    stockPreview: string[];
    stockCount: number;
    likeCount: number;
    commentCount: number;
    publishedAt: string | null;
}

export interface ListDetail extends ListSummary {
    items: ListItem[];
    isLikedByCurrentUser: boolean;
    canEdit: boolean;
}

export interface LikeResult {
    likeCount: number;
    likedByCurrentUser: boolean;
}

export interface Comment extends LikeResult {
    id: number;
    body: string;
    author: UserPublic;
    createdAt: string;
    edited: boolean;
    replies: Comment[];
}

export type TradeSide = 'BUY' | 'SELL';

export interface TradeRequest {
    stockId: number;
    side: TradeSide;
    shares: number;
}

export interface Trade {
    id: number;
    symbol: string;
    side: TradeSide;
    shares: number;
    fillPrice: number;
    total: number;
    executedAt: string;
}

export interface Position {
    stock: StockSummary;
    shares: number;
    averageCost: number;
    marketValue: number;
    gain: number;
}

export interface PortfolioSummary {
    cash: number;
    holdingsValue: number;
    equity: number;
    totalReturn: number;
    asOfDate?: string;
}

export interface Portfolio extends PortfolioSummary {
    positions: Position[];
    trades: Trade[];
    tradePage: number;
    tradePageSize: number;
    tradeTotal: number;
}

export interface TradeResult {
    trade: Trade;
    portfolio: PortfolioSummary;
}

export interface TrendingResponse {
    asOfDate: string;
    scoringExplanation: string;
    items: {
        rank: number;
        stock: StockSummary;
        score: number;
        investorCount: number;
        bullishCount: number;
        bearishCount: number;
    }[];
}

export interface InvestorRow {
    id: number;
    username: string;
    avatarUrl: string | null;
    totalReturn: number | null;
    publishedListCount: number;
    rank: number | null;
    portfolioPrivate: boolean;
}

export interface InvestorProfile extends InvestorRow {
    positions?: Position[];
    publishedLists: ListSummary[];
    publishedPage: number;
    publishedPageSize: number;
}
