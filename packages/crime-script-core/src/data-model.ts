import type { IconValue } from './icons';

export type DataModel = {
  schemaVersion: 3;
  version: number;
  lastUpdate: number;
  /** In preview mode, you can inspect a crime script before deciding to merge it into the main database. */
  previewMode?: boolean;
  crimeScripts: CrimeScript[];
  cast: Cast[];
  attributes: CrimeScriptAttributes[];
  locations: CrimeLocation[];
  geoLocations: GeographicLocation[];
  criminalThemes: CriminalTheme[];
  products: Product[];
  transports: Transport[];
  partners: Partner[];
  starterBundle?: StarterBundleMetadata;
  //serviceProviders: ServiceProvider[];
  // articles: NewsArticle[];
};

export const defaultModel: DataModel = {
  schemaVersion: 3,
  version: 1,
  lastUpdate: new Date().valueOf(),
  crimeScripts: [],
  cast: [],
  attributes: [],
  locations: [],
  geoLocations: [],
  criminalThemes: [],
  products: [],
  transports: [],
  partners: [],
  // serviceProviders: [],
  // articles: [],
};

export enum STATUS {
  FIRST_DRAFT = 1,
  READY_FOR_REVIEW,
  UNDER_REVIEW,
  REVIEWED,
  FINISHED,
}

export enum LITERATURE_TYPE {
  CASE_STUDY = 1,
  THESIS,
  REPORT,
  TECHNICAL_REPORT,
  PRODUCER_WEBSITE,
  WHITE_PAPER,
  CONFERENCE_PROCEEDING,
  PATENT,
  POPULAR_MEDIA,
  CONSENSUS_STATEMENT,
  EMPERICAL_PR,
  REVIEW_PR,
  SYSTEMATIC_REVIEW_PR,
  META_ANALYSIS_PR,
}

export type SearchResult = {
  crimeScriptIdx: number;
  totalScore: number;
  acts: {
    sceneIdx: number;
    variantIdx: number;
    score: number;
  }[];
};

export enum SearchScore {
  EXACT_MATCH = 3,
  PARENT_MATCH = 2,
  OTHER_MATCH = 1,
}

export type FlexSearchResult = [
  crimeScriptIdx: number,
  sceneIdx: number,
  variantIdx: number,
  score: number,
  desc?: string,
  activityId?: ID,
];

export type CrimeScriptFilter = {
  criminalThemeIds: ID[];
  productIds: ID[];
  geoLocationIds: ID[];
  locationIds: ID[];
  roleIds: ID[];
  attributeIds: ID[];
  transportIds: ID[];
};

export type ID = string;

export type Labelled = {
  id: ID;
  label: string;
  description?: string;
  /** If true, has a description */
  hasDesc?: boolean;
  /** Abbreviation */
  abbrev?: string;
};

export type Literature = Labelled & {
  url?: string;
  authors?: string;
  type?: LITERATURE_TYPE;
  /** What this source supports in the script. */
  usedFor?: string;
};

export type ContentLanguage = 'nl' | 'en';
export type ScriptClassification = 'public' | 'restricted';
export type ScriptMode = ScriptClassification;

export type StarterBundleMetadata = {
  id: string;
  version: string;
  locale: ContentLanguage;
  title: string;
  /** ISO 8601 publication date. */
  publishedAt: string;
  /** Optional editorial metadata used by public bundles. */
  license?: string;
  licenseUrl?: string;
  attribution?: string;
  disclaimer?: string;
};

export type StarterOrigin = {
  bundleId: string;
  bundleVersion: string;
  scriptId: ID;
};

export type SuggestionOrigin = StarterOrigin & {
  itemId: ID;
  kind: 'indicator' | 'measure';
};

export type CrimeScript = Labelled & {
  /** Optional embedded script image retained for backwards compatibility. */
  url?: string;
  /** Script icon. Scene and activity-group icons are not part of the model. */
  icon?: IconValue;
  /** Up to four icons forming the script's visual identity. */
  icons?: IconValue[];
  classification: ScriptClassification;
  /** Stable identifier shared by public and restricted counterparts. */
  scriptFamilyId: ID;
  owner: ID;
  /** Epoch time when last updated */
  updated: number;
  reviewer: ID[];
  status: STATUS;
  /** Literature referred to in this article */
  literature: Literature[];
  /** Stages in the crime script */
  stages: Scene[];
  tracks?: Track[];
  productIds: ID[];
  criminalThemeIds: ID[];
  /** Geographic locations on the map */
  geoLocationIds?: ID[];
  language: ContentLanguage;
  /** Permanent provenance; review does not remove this value. */
  aiGenerated: boolean;
  /** Editors and administrators may clear this after expert review. */
  unreviewed?: boolean;
  starterOrigin?: StarterOrigin;
};

export type Measure = Labelled & {
  /** Category the measure belongs to, e.g. situational crime prevention or other */
  cat: string;
  partners: ID[];
  /** Internal provenance; not shown as an editor grouping. */
  derivedFrom?: SuggestionOrigin;
  /** Snapshot retained even if the source script later changes. */
  inheritedSources?: Literature[];
};

export enum ATTRIBUTE_TYPE {
  /**
   * A set of tools, machinery, or apparatus used for a specific purpose.
   * Examples: Computers, laboratory equipment, gym machines.
   */
  EQUIPMENT = 1,
  /**
   * Handheld devices or instruments used to perform specific tasks.
   * Examples: Hammer, screwdriver, pliers.
   */
  TOOLS,
  /**
   * Wearable items or personal apparatus designed for specific functions, protection, or performance enhancement.
   * Examples: Diving suit, overalls, helmet, safety harness, sports gear.
   */
  GEAR,
  /**
   * Electronic items designed for communication, computing, and multimedia purposes.
   * Examples: Smartphones, tablets, laptops, smartwatches.
   */
  DEVICES,
  /** Supplementary items that add functionality or compliance to a primary item or system (e.g., license plates, phone cases). */
  ACCESSORIES,
  /** Official documents and records used for legal, financial, and administrative purposes (e.g., accounting books, contracts, manuals) */
  DOCUMENTATION,
  CYBER,
  OTHER,
}

export type Transport = Labelled & Hierarchical;

export type Product = Labelled & Hierarchical;

export type CriminalTheme = Labelled & Hierarchical;

export type GeographicLocation = Labelled & Hierarchical;

export type Opportunity = Labelled & Hierarchical;

export type Indicator = Labelled & Hierarchical & {
  derivedFrom?: SuggestionOrigin;
  inheritedSources?: Literature[];
};

export type Partner = Labelled & Hierarchical;

export type ServiceProvider = Labelled & Hierarchical;

export type CrimeLocation = Labelled & Hierarchical;

export type CrimeScriptAttributes = Labelled & Hierarchical;

/** A track is a specific flow through a crime script, combining one or more variants of a scene */
export type Track = Labelled & {
  sceneVariants: { [sceneID: ID]: ID | undefined };
};

/**
 * A crime script consists of different scenes, where a scene is a distinct segment
 * in a sequence where various activities (acts) occur, and it also suggests the
 * possibility of different approaches or methods being used to achieve similar
 * outcomes within that segment.
 */
export type Scene = Labelled & {
  /** Overarching act, such as for financial dealings or generic stuff */
  isGeneric?: boolean;
  /** Currently selected variant ID */
  selectedVariantId?: ID;
  /** Act variants owned by this scene */
  variants: Act[];
};

export type Act = Labelled & {
  /** Locations to perform the activity */
  locationIds?: ID[];
  /** Barriers or measures to prevent or stop crime */
  measures: Measure[];
  /** Opportunities related to the act */
  opportunities: Opportunity[];
  /** Indicator of the act */
  indicators: Indicator[];
  /** A list of activities that takes place in this phase */
  activities: Activity[];
  // description: string[];
  conditions: Condition[];
};

export type ActivityPhase = {
  label: string;
  /** Locations to perform the activity */
  locationIds?: ID[];
  /** A list of activities that takes place in this phase */
  activities: Activity[];
  // description: string[];
  conditions: Condition[];
};

export enum ActivityType {
  NONE = 0,
  HAS_CAST = 1,
  HAS_ATTRIBUTES = 2,
  HAS_TRANSPORT = 4,
  HAS_SERVICE_PROVIDER = 8,
  // HAS_CAST_ATTRIBUTES = 4,
}

export type Activity = Labelled & {
  /** Header, purely to organize content into two levels */
  header?: boolean;
  /** Parent step for an explicit two-level step hierarchy */
  parentId?: ID;
  /** Potential observable artefacts, not proof that the activity occurred. */
  observableTraces?: string[];
  /** An analyst's verification question, not an offender decision. */
  decisionPoint?: string;
  type?: ActivityType | ActivityType[];
  cast?: ID[];
  attributes?: ID[];
  transports?: ID[];
  /** Crime scripts that further describe a process referenced by this activity. */
  relatedScriptIds?: ID[];
};

export type Hierarchical = { synonyms?: string[]; parents?: ID[] };

export type Cast = Labelled & Hierarchical;

export type Condition = Labelled & {
  type: ConditionType;
};

export enum ConditionType {
  Prerequisite = 'Prerequisite',
  Facilitator = 'Facilitator',
  Enforcement = 'Enforcement',
}

export const ConditionTypeOptions = [
  { id: ConditionType.Prerequisite, label: 'Prerequisite' },
  { id: ConditionType.Facilitator, label: 'Facilitator' },
  { id: ConditionType.Enforcement, label: 'Enforcement' },
];

export type Skill = Labelled & {
  level: LevelType;
};

export enum LevelType {
  Beginner = 'Beginner',
  Intermediate = 'Intermediate',
  Expert = 'Expert',
}

export const LevelTypeOptions = [
  { id: LevelType.Beginner, label: 'Beginner' },
  { id: LevelType.Intermediate, label: 'Intermediate' },
  { id: LevelType.Expert, label: 'Expert' },
];

export type NewsArticle = {
  id: ID;
  url: string;
  imageUrl?: string;
  title: string;
  text: string;
  tags: string[];
  source?: string;
  publishedAt?: Date;
  created?: Date;
};
