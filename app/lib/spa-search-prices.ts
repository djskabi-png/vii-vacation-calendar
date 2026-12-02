import type { DiscoveryItem } from '../data/world-data';
import { isSpaDayPassPackage, spaPlusAudience } from '../data/spa-audience.ts';
import type { SpaPlusPackage } from '../data/spaplus';
import type { SpaPackageService } from "../data/spa-landings.ts";
import type { SpaSearchAudienceId } from '../data/spa-search-landings';

export type SpaPriceIndex = { all:number[] } & Partial<Record<SpaSearchAudienceId,number[]>>;
export type SpaServiceOffer = {
  services: SpaPackageService[];
  price: number;
  audience: ReturnType<typeof spaPlusAudience>;
  meal: boolean;
  dayPass: boolean;
};

const audienceKeys={יחיד:'single',זוג:'couple',קבוצה:'group'} as const;
export function spaPackagePriceIndex(packages:SpaPlusPackage[]):SpaPriceIndex {
  const index:SpaPriceIndex={all:[]};
  for(const pack of packages){
    if(!Number.isFinite(pack.price)||pack.price<=0)continue;
    index.all.push(pack.price);
    const source=spaPlusAudience(pack);
    if(source!=='לא צוין'&&source!=='יום כיף')(index[audienceKeys[source]]??=[]).push(pack.price);
    if(isSpaDayPassPackage(pack))(index['day-pass']??=[]).push(pack.price);
  }
  for(const key of Object.keys(index) as (keyof SpaPriceIndex)[])index[key]=[...new Set(index[key])].sort((a,b)=>a-b);
  return index;
}

export function pricedSpaSearchItem(item:DiscoveryItem,audience:SpaSearchAudienceId|'',min=0,max=Infinity,dayPassOnly=false,mealOnly=false,services:readonly SpaPackageService[]=[]):DiscoveryItem|null {
  if (services.length) {
    const requiresDayPass = dayPassOnly || audience === "day-pass";
    const prices = (item.spaServiceOffers || []).filter((offer) =>
      services.every((service) => offer.services.includes(service))
      && (!requiresDayPass || offer.dayPass)
      && (!mealOnly || offer.meal)
      && (!audience || audience === "day-pass" || (offer.audience in audienceKeys && audienceKeys[offer.audience as keyof typeof audienceKeys] === audience))
      && offer.price >= min && offer.price <= max).map((offer) => offer.price);
    if (!prices.length) return null;
    return { ...item, spaSelectedServices: [...services], ...(requiresDayPass ? { spaDayPassOnly: true } : {}),
      ...(mealOnly ? { spaMealOnly: true } : {}), priceLabel: 'החל מ ₪ ' + Math.min(...prices).toLocaleString('he-IL') };
  }
  const index = mealOnly
    ? (dayPassOnly ? item.spaMealDayPassPrices : item.spaMealPrices)
    : (dayPassOnly ? item.spaDayPassPrices : item.spaPackagePrices);
  const requiresDayPass=dayPassOnly||audience==='day-pass';
  if ((requiresDayPass || mealOnly) && !index) return null;
  if(!index)return min>0||Number.isFinite(max)?null:audience?{...item,priceLabel:undefined}:item;
  const prices=(audience?index[audience]||[]:index.all).filter(value=>Number.isFinite(value)&&value>0&&value>=min&&value<=max);
  if(!prices.length)return requiresDayPass||mealOnly||min>0||Number.isFinite(max)?null:{...item,priceLabel:undefined};
  return {...item,...(requiresDayPass?{spaDayPassOnly:true}:{}),...(mealOnly?{spaMealOnly:true}:{}),priceLabel:`החל מ ₪ ${Math.min(...prices).toLocaleString('he-IL')}`};
}

export function spaPriceQuery(params:URLSearchParams,minText:string,maxText:string) {
  const min=minText.trim()?Number(minText):0,max=maxText.trim()?Number(maxText):Infinity;
  if(!Number.isFinite(min)||(maxText.trim()&&!Number.isFinite(max))||min<0||max<0||Number.isNaN(max)||min>max)return null;
  const query=new URLSearchParams(params);
  if(min>0)query.set('minPrice',String(min));else query.delete('minPrice');
  if(Number.isFinite(max))query.set('maxPrice',String(max));else query.delete('maxPrice');
  return query;
}
