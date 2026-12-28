(() => {
  "use strict";

  const api = globalThis.browser ?? globalThis.chrome;
  void api;

  /**
   * Normalize free-form HTML attributes, labels, and hint text into lowercase
   * space-separated tokens so camelCase, snake_case, kebab-case, and labels match uniformly.
   */
  function normalizeText(input) {
    if (input === null || input === undefined) return "";
    return String(input)
      .replace(/%/g, " percent ")
      .replace(/&/g, " and ")
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
      .replace(/[_\-./\\|:,;()[\]{}'"`?*!@#=+~<>]+/g, " ")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function hasPhrase(paddedText, phrase) {
    if (!paddedText || !phrase) return false;
    return paddedText.includes(` ${phrase} `);
  }

  const SENSITIVE_PATTERNS = [
    "password",
    "passcode",
    "pass word",
    "current password",
    "new password",
    "confirm password",
    "otp",
    "one time password",
    "one time code",
    "verification code",
    "security code",
    "captcha",
    "recaptcha",
    "hcaptcha",
    "turnstile",
    "credit card",
    "debit card",
    "cardholder","card holder","card name","payment card","card number",
    "card no",
    "cvv",
    "cvc",
    "csc",
    "card expiry",
    "expiration date",
    "atm pin",
    "mpin",
    "upi pin",
    "security pin",
    "login pin",
    "bank account",
    "account number",
    "ifsc",
    "routing number",
    "iban",
    "ssn",
    "social security",
    "aadhaar",
    "aadhar",
    "pan card",
    "pan number",
    "passport number",
    "honeypot",
    "do not fill",
    "leave blank"
  ];

  const NON_APPLICANT_PATTERNS = [
    "father",
    "father name",
    "fathers name",
    "mother",
    "mother name",
    "mothers name",
    "guardian",
    "parent name",
    "parents name",
    "spouse",
    "husband",
    "wife",
    "emergency contact",
    "emergency phone",
    "emergency number",
    "referee",
    "reference",
    "references",
    "recommender",
    "supervisor name",
    "supervisor email",
    "manager name",
    "manager email",
    "hr email",
    "recruiter name",
    "recruiter email"
  ];

  const CONSENT_CHECKBOX_PATTERNS = [
    "terms",
    "conditions",
    "privacy policy",
    "consent",
    "acknowledge",
    "certify",
    "declare",
    "i agree",
    "agree to",
    "subscribe",
    "newsletter",
    "marketing",
    "background check",
    "code of conduct"
  ];

  const OPEN_QUESTION_PATTERNS = [
    "why do you want",
    "why this company",
    "why join",
    "why are you interested",
    "why should we hire",
    "why you",
    "tell us about yourself",
    "tell me about yourself",
    "about yourself",
    "introduce yourself",
    "your strengths",
    "strengths and weaknesses",
    "greatest strength",
    "biggest weakness",
    "cover letter",
    "statement of purpose",
    "motivation",
    "what motivates you",
    "what excites you",
    "career goal",
    "career objective",
    "additional information",
    "anything else",
    "describe a challenge",
    "challenging project",
    "proudest achievement",
    "how would you",
    "what makes you a good fit",
    "why this role",
    "why internship"
  ];

  const AUTOCOMPLETE_MAP = {
    "given-name": "personal.firstName",
    "additional-name": "personal.middleName",
    "family-name": "personal.lastName",
    name: "personal.fullName",
    email: "personal.email",
    tel: "personal.phone",
    "tel-national": "personal.phone",
    "tel-local": "personal.phone",
    "tel-country-code": "personal.phoneCountryCode",
    bday: "personal.dob",
    "bday-day": "personal.dobDay",
    "bday-month": "personal.dobMonth",
    "bday-year": "personal.dobYear",
    sex: "personal.gender",
    "street-address": "personal.address",
    "address-line1": "personal.address",
    "address-level2": "personal.city",
    "address-level1": "personal.state",
    country: "personal.country",
    "country-name": "personal.country",
    "postal-code": "personal.pincode",
    organization: "experience.company",
    "organization-title": "experience.role"
  };

  /**
   * Field definitions with weighted phrases and negative penalties.
   * Weights are calibrated so specific phrases beat generic tokens (e.g. "first name" vs "name").
   */
  const FIELD_RULES = [
    { key: "personal.middleName", phrases:[["middle name",80]] },
    { key: "yearsExperience", phrases:[["years of experience",90],["years experience",90]] },
    { key: "education.gradMonth", phrases:[["graduation month",78],["month of graduation",78]] },
    { key: "personal.preferredName", phrases: ["preferred name","nickname","known as","name you go by","chosen name"].map(x=>[x,85]) },
    { key: "preferences.availableFrom", phrases: ["earliest start","available from","date of joining","expected joining date","when can you start"].map(x=>[x,85]) },
    { key: "preferences.discoverySource", phrases: ["how did you hear about","where did you find","where did you learn about","referral source","source of application","how did you find out","discovery source"].map(x=>[x,85]) },
    {
      key: "personal.firstName",
      phrases: [
        ["first name", 56],
        ["firstname", 56],
        ["given name", 56],
        ["forename", 52],
        ["fname", 50],
        ["f name", 48],
        ["legal first name", 58],
        ["preferred first name", 54]
      ],
      negatives: ["last", "surname", "family", "middle", "company", "college", "school", "project"]
    },
    {
      key: "personal.lastName",
      phrases: [
        ["last name", 56],
        ["lastname", 56],
        ["family name", 56],
        ["surname", 56],
        ["lname", 50],
        ["l name", 48],
        ["legal last name", 58],
        ["second name", 44]
      ],
      negatives: ["first", "given", "middle", "company", "college", "school"]
    },
    {
      key: "personal.fullName",
      phrases: [
        ["full name", 56],
        ["fullname", 56],
        ["your name", 50],
        ["applicant name", 54],
        ["candidate name", 54],
        ["complete name", 50],
        ["legal name", 52],
        ["name as per", 50],
        ["student name", 48],
        ["name", 26]
      ],
      negatives: [
        "first",
        "last",
        "surname",
        "given",
        "family",
        "middle",
        "user",
        "username",
        "company",
        "employer",
        "organization",
        "organisation",
        "college",
        "university",
        "school",
        "institute",
        "institution",
        "project",
        "file",
        "city",
        "state",
        "country",
        "branch",
        "degree",
        "bank",
        "holder",
        "domain",
        "board"
      ]
    },
    {
      key: "personal.email",
      expectedTypes: ["email"],
      phrases: [
        ["confirm email", 52],
        ["re enter email", 52],
        ["reenter email", 52],
        ["email address", 56],
        ["e mail address", 56],
        ["email id", 56],
        ["mail id", 50],
        ["personal email", 54],
        ["primary email", 54],
        ["email", 48],
        ["e mail", 48]
      ],
      negatives: ["company email", "college email", "official college", "work email", "alternate email"]
    },
    {
      key: "personal.phoneCountryCode",
      phrases: [
        ["country code", 54],
        ["dial code", 54],
        ["isd code", 56],
        ["phone code", 54],
        ["calling code", 54],
        ["tel country code", 56]
      ],
      negatives: ["postal", "zip", "pin", "verification", "coupon", "referral"]
    },
    {
      key: "personal.altPhone",
      expectedTypes: ["tel"],
      phrases: [
        ["alternate phone", 58],
        ["alt phone", 58],
        ["alternative phone", 58],
        ["secondary phone", 58],
        ["alternate mobile", 58],
        ["secondary mobile", 58],
        ["alternate contact", 56],
        ["other phone", 52],
        ["home phone", 50],
        ["phone 2", 52],
        ["mobile 2", 52],
        ["landline", 46]
      ],
      negatives: ["primary", "emergency"]
    },
    {
      key: "personal.phone",
      expectedTypes: ["tel"],
      phrases: [
        ["phone number", 54],
        ["mobile number", 54],
        ["mobile no", 54],
        ["contact number", 54],
        ["contact no", 54],
        ["whatsapp number", 52],
        ["whatsapp no", 52],
        ["whatsapp", 46],
        ["cell phone", 52],
        ["cellphone", 52],
        ["telephone", 50],
        ["ph no", 48],
        ["tel no", 48],
        ["tel", 42],
        ["primary phone", 54],
        ["phone", 46],
        ["mobile", 46],
        ["cell", 36]
      ],
      negatives: [
        "alt",
        "alternate",
        "alternative",
        "secondary",
        "other phone",
        "country code",
        "dial code",
        "isd",
        "extension",
        "ext",
        "fax",
        "device"
      ]
    },
    {
      key: "personal.dob",
      expectedTypes: ["date"],
      phrases: [
        ["date of birth", 60],
        ["birth date", 58],
        ["birthdate", 58],
        ["birthday", 54],
        ["dob", 56],
        ["d o b", 56]
      ],
      negatives: ["start", "end", "graduation", "passing", "join", "day", "month", "year"]
    },
    {
      key: "personal.dobDay",
      phrases: [
        ["birth day", 52],
        ["dob day", 56],
        ["day of birth", 56],
        ["birth dd", 52]
      ],
      negatives: ["notice", "available", "working"]
    },
    {
      key: "personal.dobMonth",
      phrases: [
        ["birth month", 54],
        ["dob month", 56],
        ["month of birth", 56]
      ],
      negatives: ["start", "end", "graduation", "notice", "experience"]
    },
    {
      key: "personal.dobYear",
      phrases: [
        ["birth year", 54],
        ["dob year", 56],
        ["year of birth", 56]
      ],
      negatives: ["start", "graduation", "passing", "completion", "experience"]
    },
    {
      key: "personal.gender",
      phrases: [
        ["gender", 54],
        ["sex", 48],
        ["gender identity", 56]
      ],
      negatives: []
    },
    {
      key: "personal.address",
      phrases: [
        ["street address", 56],
        ["mailing address", 54],
        ["current address", 54],
        ["permanent address", 54],
        ["residential address", 54],
        ["address line 1", 56],
        ["address 1", 50],
        ["house no", 44],
        ["street", 40],
        ["locality", 36],
        ["address", 44]
      ],
      negatives: [
        "email",
        "e mail",
        "url",
        "web",
        "linkedin",
        "github",
        "portfolio",
        "ip",
        "mac",
        "line 2",
        "city",
        "state",
        "zip",
        "postal",
        "pin",
        "country",
        "college",
        "company"
      ]
    },
    {
      key: "personal.city",
      phrases: [
        ["current city", 54],
        ["city", 48],
        ["town", 42],
        ["hometown", 46],
        ["district", 40]
      ],
      negatives: ["preferred", "relocate", "college", "university", "state", "country"]
    },
    {
      key: "personal.state",
      phrases: [
        ["state province", 54],
        ["province", 48],
        ["state", 44],
        ["region", 32]
      ],
      negatives: ["united states", "statement", "status", "country", "visa"]
    },
    {
      key: "personal.country",
      phrases: [
        ["country of residence", 54],
        ["country", 48],
        ["nation", 36]
      ],
      negatives: ["code", "dial", "phone", "calling", "nationality", "citizenship", "authorize", "authorized"]
    },
    {
      key: "personal.pincode",
      phrases: [
        ["postal code", 58],
        ["zip code", 58],
        ["zipcode", 58],
        ["pin code", 56],
        ["pincode", 58],
        ["postcode", 56],
        ["post code", 56],
        ["postal", 44],
        ["zip", 46]
      ],
      negatives: ["atm", "otp", "security", "upi", "login", "bank"]
    },
    {
      key: "personal.nationality",
      phrases: [
        ["nationality", 56],
        ["citizenship", 54],
        ["country of citizenship", 58],
        ["citizen of", 48]
      ],
      negatives: ["visa", "sponsorship"]
    },
    {
      key: "tenthPercentage",
      phrases: [
        ["10th percent", 62],
        ["10th marks", 60],
        ["10th cgpa", 58],
        ["10th", 50],
        ["tenth percent", 62],
        ["tenth marks", 60],
        ["class 10", 56],
        ["class x", 56],
        ["ssc percent", 58],
        ["ssc marks", 58],
        ["ssc", 46],
        ["sslc", 52],
        ["matriculation", 54],
        ["matric", 48]
      ],
      negatives: ["12th", "twelfth", "hsc", "board", "year", "school"]
    },
    {
      key: "twelfthPercentage",
      phrases: [
        ["12th percent", 62],
        ["12th marks", 60],
        ["12th cgpa", 58],
        ["12th", 50],
        ["twelfth percent", 62],
        ["twelfth marks", 60],
        ["class 12", 56],
        ["class xii", 56],
        ["hsc percent", 58],
        ["hsc marks", 58],
        ["hsc", 46],
        ["higher secondary", 54],
        ["intermediate", 46],
        ["10 plus 2", 54],
        ["puc", 48]
      ],
      negatives: ["10th", "tenth", "ssc", "board", "year", "school"]
    },
    {
      key: "education.college",
      phrases: [
        ["college name", 58],
        ["university name", 58],
        ["institute name", 58],
        ["institution name", 56],
        ["school name", 54],
        ["educational institution", 58],
        ["college", 52],
        ["university", 52],
        ["institute", 48],
        ["institution", 46],
        ["alma mater", 52],
        ["school", 42],
        ["campus", 38]
      ],
      negatives: ["company", "employer", "10th", "12th", "high school"]
    },
    {
      key: "education.degree",
      phrases: [
        ["highest degree", 56],
        ["highest qualification", 56],
        ["degree", 52],
        ["qualification", 48],
        ["education level", 52],
        ["program", 34],
        ["course", 34]
      ],
      negatives: ["branch", "major", "specialization", "stream", "year", "percent", "cgpa"]
    },
    {
      key: "education.branch",
      phrases: [
        ["field of study", 58],
        ["area of study", 56],
        ["specialization", 54],
        ["specialisation", 54],
        ["branch", 52],
        ["major", 50],
        ["stream", 48],
        ["discipline", 46],
        ["concentration", 46],
        ["department", 38]
      ],
      negatives: ["bank", "office", "military"]
    },
    {
      key: "education.cgpa",
      phrases: [
        ["cgpa", 58],
        ["c g p a", 58],
        ["cumulative gpa", 58],
        ["gpa", 54],
        ["grade point", 52],
        ["sgpa", 50]
      ],
      negatives: ["scale", "max", "maximum", "10th", "12th"]
    },
    {
      key: "education.percentage",
      phrases: [
        ["degree percent", 56],
        ["graduation percent", 56],
        ["overall percent", 54],
        ["aggregate percent", 54],
        ["aggregate", 46],
        ["percentage", 48],
        ["marks percent", 52],
        ["percent", 34]
      ],
      negatives: ["10th", "tenth", "12th", "twelfth", "ssc", "hsc", "sslc", "matric", "hike"]
    },
    {
      key: "education.startYear",
      phrases: [
        ["admission year", 56],
        ["enrollment year", 56],
        ["joining year", 52],
        ["start year", 46],
        ["from year", 44],
        ["commencement year", 52]
      ],
      sectionBoost: { education: 16 },
      negatives: ["experience", "employment", "work", "company", "birth"]
    },
    {
      key: "education.gradYear",
      phrases: [
        ["graduation year", 58],
        ["grad year", 58],
        ["passing year", 58],
        ["year of passing", 58],
        ["passout year", 58],
        ["pass out year", 58],
        ["year of completion", 58],
        ["completion year", 56],
        ["expected graduation", 56],
        ["year of graduation", 58],
        ["end year", 44],
        ["class of", 48],
        ["yop", 50],
        ["batch", 36]
      ],
      sectionBoost: { education: 14 },
      negatives: ["experience", "employment", "birth"]
    },
    {
      key: "links.linkedin",
      expectedTypes: ["url"],
      phrases: [
        ["linkedin profile", 62],
        ["linkedin url", 62],
        ["linkedin link", 62],
        ["linked in", 58],
        ["linkedin", 60]
      ],
      negatives: []
    },
    {
      key: "links.github",
      expectedTypes: ["url"],
      phrases: [
        ["github profile", 62],
        ["github url", 62],
        ["github link", 62],
        ["git hub", 58],
        ["github", 60]
      ],
      negatives: []
    },
    {
      key: "links.leetcode",
      expectedTypes: ["url"],
      phrases: [
        ["leetcode", 60],
        ["leet code", 58],
        ["coding profile", 48],
        ["competitive programming", 46],
        ["hackerrank", 46],
        ["codechef", 46],
        ["codeforces", 46]
      ],
      negatives: []
    },
    {
      key: "links.twitter",
      expectedTypes: ["url"],
      phrases: [
        ["twitter profile", 60],
        ["twitter url", 60],
        ["twitter handle", 58],
        ["twitter", 56],
        ["x profile", 50],
        ["x handle", 50]
      ],
      negatives: []
    },
    {
      key: "links.portfolio",
      expectedTypes: ["url"],
      phrases: [
        ["portfolio url", 58],
        ["portfolio link", 58],
        ["portfolio website", 58],
        ["personal website", 56],
        ["personal site", 54],
        ["portfolio", 52],
        ["website url", 48],
        ["website", 42],
        ["homepage", 44],
        ["blog", 38]
      ],
      negatives: ["company website", "employer website", "linkedin", "github", "project link", "project url"]
    },
    {
      key: "links.resumeUrl",
      expectedTypes: ["url"],
      phrases: [
        ["resume url", 60],
        ["resume link", 60],
        ["cv url", 60],
        ["cv link", 60],
        ["drive link", 46],
        ["google drive", 42]
      ],
      negatives: []
    },
    {
      key: "experience.company",
      phrases: [
        ["company name", 54],
        ["current company", 56],
        ["previous company", 54],
        ["employer name", 56],
        ["employer", 52],
        ["organization name", 54],
        ["organisation name", 54],
        ["organization", 46],
        ["organisation", 46],
        ["company", 46],
        ["workplace", 48],
        ["firm", 40]
      ],
      sectionBoost: { experience: 16 },
      negatives: ["college", "university", "school", "size", "industry", "website", "why", "hear about"]
    },
    {
      key: "experience.role",
      phrases: [
        ["job title", 56],
        ["current title", 54],
        ["current title",65],["current role", 56],
        ["current designation", 56],
        ["designation", 52],
        ["position held", 54],
        ["role title", 54],
        ["role", 38],
        ["position", 36],
        ["title", 28]
      ],
      sectionBoost: { experience: 16 },
      negatives: [
        "project",
        "mr",
        "mrs",
        "salutation",
        "prefix",
        "applying",
        "applied",
        "desired",
        "preferred",
        "job opening"
      ]
    },
    {
      key: "experience.startDate",
      expectedTypes: ["date", "month"],
      phrases: [
        ["start date", 50],
        ["from date", 48],
        ["date joined", 52],
        ["joining date", 46],
        ["worked from", 54],
        ["employment start", 56]
      ],
      sectionBoost: { experience: 18 },
      negatives: ["available", "earliest", "notice", "birth", "education", "college"]
    },
    {
      key: "experience.endDate",
      expectedTypes: ["date", "month"],
      phrases: [
        ["end date", 50],
        ["to date", 48],
        ["leaving date", 52],
        ["worked until", 54],
        ["worked till", 54],
        ["employment end", 56],
        ["relieving date", 54]
      ],
      sectionBoost: { experience: 18 },
      negatives: ["birth", "graduation", "education", "college"]
    },
    {
      key: "experience.current",
      phrases: [
        ["currently working", 56],
        ["i currently work here", 60],
        ["currently work here", 58],
        ["presently working", 56],
        ["still working", 54],
        ["current employer", 46]
      ],
      sectionBoost: { experience: 14 },
      negatives: []
    },
    {
      key: "experience.description",
      phrases: [
        ["job description", 54],
        ["role description", 54],
        ["key responsibilities", 56],
        ["responsibilities", 50],
        ["work summary", 52],
        ["duties", 48],
        ["achievements", 40],
        ["description", 26]
      ],
      sectionBoost: { experience: 18 },
      negatives: ["project", "company description", "job opening"]
    },
    {
      key: "projects.title",
      phrases: [
        ["project title", 58],
        ["project name", 58]
      ],
      sectionBoost: { projects: 18 },
      negatives: ["company", "job"]
    },
    {
      key: "projects.description",
      phrases: [
        ["project description", 58],
        ["project summary", 56],
        ["about project", 54],
        ["project details", 54]
      ],
      sectionBoost: { projects: 18 },
      negatives: []
    },
    {
      key: "projects.link",
      expectedTypes: ["url"],
      phrases: [
        ["project link", 58],
        ["project url", 58],
        ["demo link", 54],
        ["live link", 50],
        ["repo link", 54],
        ["repository url", 56],
        ["repository link", 56]
      ],
      sectionBoost: { projects: 18 },
      negatives: []
    },
    {
      key: "projects.techStack",
      phrases: [
        ["tech stack", 58],
        ["technologies used", 54],
        ["tools used", 50],
        ["frameworks used", 50]
      ],
      sectionBoost: { projects: 18 },
      negatives: []
    },
    {
      key: "skills",
      phrases: [
        ["technical skills", 58],
        ["key skills", 56],
        ["core skills", 56],
        ["programming languages", 52],
        ["skill set", 56],
        ["skillset", 56],
        ["skills", 52],
        ["competencies", 46],
        ["technologies", 38]
      ],
      negatives: ["soft skills", "rating", "years of"]
    },
    {
      key: "preferences.noticePeriod",
      phrases: [
        ["notice period", 58],
        ["days notice", 56],
        ["available to join", 54],
        ["when can you start", 54],
        ["earliest start", 52],
        ["joining time", 50],
        ["availability", 40],
        ["how soon", 44]
      ],
      negatives: []
    },
    {
      key: "preferences.currentCTC",
      phrases: [
        ["current ctc", 60],
        ["current salary", 60],
        ["present ctc", 60],
        ["present salary", 58],
        ["current compensation", 60],
        ["current package", 58],
        ["current pay", 56],
        ["last drawn", 56]
      ],
      negatives: ["expected", "desired"]
    },
    {
      key: "preferences.expectedCTC",
      phrases: [
        ["expected ctc", 60],
        ["expected salary", 60],
        ["desired salary", 60],
        ["desired compensation", 60],
        ["expected compensation", 60],
        ["expected package", 58],
        ["salary expectation", 60],
        ["salary expectations", 60],
        ["ctc expectation", 60],
        ["expected pay", 56],
        ["compensation expectation", 58],
        ["ctc", 36],
        ["salary", 32]
      ],
      negatives: ["current", "present", "last drawn", "previous"]
    },
    {
      key: "preferences.willingToRelocate",
      phrases: [
        ["willing to relocate", 60],
        ["open to relocation", 60],
        ["open to relocate", 60],
        ["ready to relocate", 58],
        ["relocate", 50],
        ["relocation", 48]
      ],
      negatives: ["location", "preferred location"]
    },
    {
      key: "preferences.workAuthorization",
      phrases: [
        ["work authorization", 60],
        ["work authorisation", 60],
        ["authorized to work", 60],
        ["authorised to work", 60],
        ["legally authorized", 60],
        ["eligible to work", 58],
        ["right to work", 58],
        ["work permit", 56],
        ["require visa sponsorship", 56],
        ["need visa sponsorship", 56],
        ["visa sponsorship", 54],
        ["require sponsorship", 54],
        ["need sponsorship", 54],
        ["sponsorship", 46]
      ],
      negatives: []
    },
    {
      key: "preferences.preferredLocation",
      phrases: [
        ["preferred location", 58],
        ["preferred work location", 60],
        ["desired location", 58],
        ["job location", 50],
        ["work location", 48],
        ["preferred city", 56]
      ],
      negatives: ["current"]
    }
  ];

  const VALUE_SYNONYMS = [
    ["linkedin","linked in"],["company website","careers page","company careers page"],["referral","employee referral"],
    ["job board","indeed","naukri","internshala"],["campus","college placement","campus placement"],["social media","twitter","x","instagram"],
    ["b tech", "btech", "b e", "bachelor of technology", "bachelor of engineering", "bachelors", "bachelor"],
    ["m tech", "mtech", "m e", "master of technology", "master of engineering", "masters", "master"],
    ["b sc", "bsc", "bachelor of science"],
    ["m sc", "msc", "master of science"],
    ["bca", "bachelor of computer applications"],
    ["mca", "master of computer applications"],
    ["bba", "bachelor of business administration"],
    ["mba", "master of business administration"],
    ["phd", "ph d", "doctorate", "doctor of philosophy"],
    ["cse", "cs", "computer science", "computer science and engineering", "computer science engineering"],
    ["it", "information technology"],
    ["ece", "electronics and communication", "electronics and communication engineering"],
    ["eee", "electrical and electronics engineering"],
    ["male", "m", "man", "he him"],
    ["female", "f", "woman", "she her"],
    ["non binary", "nonbinary", "other", "nb", "they them"],
    ["prefer not to say", "decline", "prefer not to disclose", "not specified"],
    ["india", "in", "bharat", "+91"],
    ["united states", "united states of america", "usa", "us", "u s", "u s a", "+1"],
    ["united kingdom", "uk", "u k", "great britain", "gb", "+44"],
    ["canada", "ca"],
    ["germany", "de", "deutschland"],
    ["australia", "au"],
    ["singapore", "sg"],
    ["yes", "y", "true", "willing", "available", "authorized"],
    ["no", "n", "false", "not willing", "not required", "none"],
    ["01", "1", "jan", "january"],
    ["02", "2", "feb", "february"],
    ["03", "3", "mar", "march"],
    ["04", "4", "apr", "april"],
    ["05", "5", "may"],
    ["06", "6", "jun", "june"],
    ["07", "7", "jul", "july"],
    ["08", "8", "aug", "august"],
    ["09", "9", "sep", "sept", "september"],
    ["10", "oct", "october"],
    ["11", "nov", "november"],
    ["12", "dec", "december"]
  ];

  const regions = new Map();
  for (const pair of ("AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming|DC District of Columbia|"+
    "AP Andhra Pradesh|AR Arunachal Pradesh|AS Assam|BR Bihar|CG Chhattisgarh|GA Goa|GJ Gujarat|HR Haryana|HP Himachal Pradesh|JH Jharkhand|KA Karnataka|KL Kerala|MP Madhya Pradesh|MH Maharashtra|MN Manipur|ML Meghalaya|MZ Mizoram|NL Nagaland|OD Odisha|PB Punjab|RJ Rajasthan|SK Sikkim|TN Tamil Nadu|TS Telangana|TR Tripura|UP Uttar Pradesh|UK Uttarakhand|WB West Bengal|DL Delhi|JK Jammu and Kashmir|CH Chandigarh|PY Puducherry|LA Ladakh|AN Andaman and Nicobar Islands|LD Lakshadweep").toLowerCase().split("|")) {
    regions.set(pair.slice(3),pair.slice(0,2));
  }
  const SYNONYM_LOOKUP = new Map();
  for (const group of VALUE_SYNONYMS) {
    const groupSet = new Set(group);
    for (const term of group) {
      SYNONYM_LOOKUP.set(term, groupSet);
    }
  }

  const COUNTRY_DIAL_CODES = {
    india: "+91",
    in: "+91",
    "united states": "+1",
    usa: "+1",
    us: "+1",
    canada: "+1",
    "united kingdom": "+44",
    uk: "+44",
    australia: "+61",
    germany: "+49",
    france: "+33",
    singapore: "+65"
  };

  const ITU_CALLING_CODES = new Set([
    "1", "7",
    "20", "27",
    "30", "31", "32", "33", "34", "36", "39",
    "40", "41", "43", "44", "45", "46", "47", "48", "49",
    "51", "52", "53", "54", "55", "56", "57", "58",
    "60", "61", "62", "63", "64", "65", "66",
    "81", "82", "84", "86",
    "90", "91", "92", "93", "94", "95", "98",
    "211", "212", "213", "216", "218",
    "220", "221", "222", "223", "224", "225", "226", "227", "228", "229",
    "230", "231", "232", "233", "234", "235", "236", "237", "238", "239",
    "240", "241", "242", "243", "244", "245", "246", "248", "249",
    "250", "251", "252", "253", "254", "255", "256", "257", "258",
    "260", "261", "262", "263", "264", "265", "266", "267", "268", "269",
    "290", "291", "297", "298", "299",
    "350", "351", "352", "353", "354", "355", "356", "357", "358", "359",
    "370", "371", "372", "373", "374", "375", "376", "377", "378",
    "380", "381", "382", "383", "385", "386", "387", "389",
    "420", "421", "423",
    "500", "501", "502", "503", "504", "505", "506", "507", "508", "509",
    "590", "591", "592", "593", "594", "595", "596", "597", "598", "599",
    "670", "672", "673", "674", "675", "676", "677", "678", "679",
    "680", "681", "682", "683", "685", "686", "687", "688", "689",
    "690", "691", "692",
    "850", "852", "853", "855", "856", "880", "886",
    "960", "961", "962", "963", "964", "965", "966", "967", "968",
    "970", "971", "972", "973", "974", "975", "976", "977",
    "992", "993", "994", "995", "996", "998"
  ]);

  function detectSectionCategory(sectionText) {
    const norm = ` ${normalizeText(sectionText)} `;
    if (
      norm.includes(" education ") ||
      norm.includes(" academic ") ||
      norm.includes(" qualification ") ||
      norm.includes(" university ") ||
      norm.includes(" schooling ")
    ) {
      return "education";
    }
    if (
      norm.includes(" experience ") ||
      norm.includes(" employment ") ||
      norm.includes(" work history ") ||
      norm.includes(" career ")
    ) {
      return "experience";
    }
    if (norm.includes(" project ")) {
      return "projects";
    }
    return null;
  }

  function autocompleteTokens(desc) {
    return String(desc?.autocomplete || "").toLowerCase().trim().split(/\s+/);
  }

  function isIgnoredDescriptor(desc) {
    const type = String(desc?.type || "").toLowerCase();
    if (["password", "hidden", "submit", "button", "reset", "image", "file"].includes(type)) {
      return { ignored: true, reason: type === "file" ? "file_input" : "excluded_type" };
    }

    if (autocompleteTokens(desc).some(token =>
      /^(?:new-password|current-password|one-time-code|webauthn)$|^cc-/.test(token))) {
      return { ignored: true, reason: "sensitive_autocomplete" };
    }

    const combined = ` ${normalizeText(
      [
        desc?.labelText,
        desc?.ariaLabel,
        desc?.ariaLabelledByText,
        desc?.name,
        desc?.id,
        desc?.placeholder,
        desc?.dataAttributesText,
        desc?.siblingText
      ].join(" ")
    )} `;

    if (/\b(leave (this )?(field )?(empty|blank)|honey ?pot|website hp|url confirm|fax|employee referral code|captcha|otp)\b/.test(combined)) return {ignored:true,reason:"protected"};
    for (const pattern of SENSITIVE_PATTERNS) {
      if (hasPhrase(combined, pattern)) {
        return { ignored: true, reason: "sensitive_field" };
      }
    }

    const section = normalizeText(desc?.sectionHeadingText);
    for (const pattern of NON_APPLICANT_PATTERNS) {
      if (hasPhrase(combined, pattern) || hasPhrase(" " + section + " ", pattern)) {
        return { ignored: true, reason: "non_applicant_field" };
      }
    }

    if (type === "checkbox") {
      const fullCtx = ` ${normalizeText([combined, desc?.parentText].join(" "))} `;
      for (const pattern of CONSENT_CHECKBOX_PATTERNS) {
        if (hasPhrase(fullCtx, pattern)) {
          return { ignored: true, reason: "consent_checkbox" };
        }
      }
    }

    return { ignored: false, reason: null };
  }

  function isOpenQuestionDescriptor(desc) {
    const tag = String(desc?.tagName || "").toLowerCase();
    const role = String(desc?.role || "").toLowerCase();
    const isMultiLine = tag === "textarea" || role === "textbox" || Boolean(desc?.isContentEditable);
    if (!isMultiLine) return false;

    const combined = ` ${normalizeText(
      [
        desc?.labelText,
        desc?.ariaLabel,
        desc?.ariaLabelledByText,
        desc?.placeholder,
        desc?.parentText,
        desc?.siblingText,
        desc?.name,
        desc?.id
      ].join(" ")
    )} `;

    // Exclude structured multi-line fields unless explicitly asking an open question
    if (
      hasPhrase(combined, "street address") ||
      hasPhrase(combined, "current address") ||
      hasPhrase(combined, "permanent address") ||
      hasPhrase(combined, "skills")
    ) {
      return false;
    }

    for (const pattern of OPEN_QUESTION_PATTERNS) {
      if (hasPhrase(combined, pattern)) {
        return true;
      }
    }

    // Any textarea with a question mark or long prompt (> 28 chars) that isn't an experience/project description
    const rawPrompt = [desc?.labelText, desc?.ariaLabel, desc?.placeholder].join(" ").trim();
    if (
      tag === "textarea" &&
      (rawPrompt.includes("?") || rawPrompt.length >= 28) &&
      !hasPhrase(combined, "responsibilities") &&
      !hasPhrase(combined, "job description") &&
      !hasPhrase(combined, "project description") &&
      !hasPhrase(combined, "address")
    ) {
      return true;
    }

    return false;
  }

  /**
   * Score a single field descriptor against every rule in FIELD_RULES.
   */
  function scoreDescriptor(desc) {
    const explicit=normalizeText([desc.labelText,desc.ariaLabel,desc.ariaLabelledByText,desc.placeholder].join(" "));
    if (/\b(preferred name|nickname|known as|name you go by|chosen name)\b/.test(explicit)) return {key:"personal.preferredName",score:90,confidence:"high"};
    const ac = autocompleteTokens(desc).at(-1);
    if (ac && ac !== "off" && ac !== "on" && Object.hasOwn(AUTOCOMPLETE_MAP, ac)) {
      const mapped = AUTOCOMPLETE_MAP[ac];
      if (!mapped) {
        return { key: null, score: 0, confidence: "none" };
      }
      return { key: mapped, score: 85, confidence: "high" };
    }

    const primaryNorm = ` ${normalizeText(
      [
        desc?.labelText,
        desc?.ariaLabel,
        desc?.ariaLabelledByText,
        desc?.name,
        desc?.id,
        desc?.dataAttributesText
      ].join(" ")
    )} `;

    const secondaryNorm = ` ${normalizeText(
      [desc?.placeholder, desc?.siblingText].join(" ")
    )} `;

    const contextNorm = ` ${normalizeText(
      [desc?.parentText, desc?.sectionHeadingText].join(" ")
    )} `;

    const allNorm = `${primaryNorm}${secondaryNorm}${contextNorm}`;
    const sectionCat = detectSectionCategory(
      [desc?.sectionHeadingText, desc?.name, desc?.id, desc?.dataAttributesText].join(" ")
    );
    const inputType = String(desc?.type || "").toLowerCase();
    const tagName = String(desc?.tagName || "").toLowerCase();

    // Detect salutation <select> (Mr, Ms, Mrs) so "Title" does not fill experience.role
    if (tagName === "select" && Array.isArray(desc?.options)) {
      const optSample = desc.options
        .slice(0, 8)
        .map((o) => normalizeText(o.text || o.value))
        .join(" ");
      if (
        hasPhrase(` ${optSample} `, "mr") &&
        (hasPhrase(` ${optSample} `, "ms") || hasPhrase(` ${optSample} `, "mrs"))
      ) {
        return { key: null, score: 0, confidence: "none" };
      }
    }

    let bestKey = null;
    let bestScore = 0;

    for (const rule of FIELD_RULES) {
      let score = 0;

      // Phrase matching: take the strongest matching phrase weight per bucket
      let primaryBest = 0;
      let secondaryBest = 0;
      let contextBest = 0;

      for (const [phrase, weight] of rule.phrases) {
        if (hasPhrase(primaryNorm, phrase)) {
          if (weight > primaryBest) primaryBest = weight;
        } else if (hasPhrase(secondaryNorm, phrase)) {
          const w = Math.round(weight * 0.72);
          if (w > secondaryBest) secondaryBest = w;
        } else if (hasPhrase(contextNorm, phrase)) {
          const w = Math.round(weight * 0.42);
          if (w > contextBest) contextBest = w;
        }
      }

      score += primaryBest || secondaryBest || contextBest;
      if (primaryBest && secondaryBest) {
        score += 8;
      }

      if (score <= 0) continue;

      if (Array.isArray(rule.expectedTypes) && rule.expectedTypes.includes(inputType)) {
        score += 18;
      }

      if (rule.sectionBoost && sectionCat && rule.sectionBoost[sectionCat]) {
        score += rule.sectionBoost[sectionCat];
      }

      // Negative penalties check primary + secondary closely, and context gently
      if (Array.isArray(rule.negatives)) {
        for (const neg of rule.negatives) {
          if (hasPhrase(primaryNorm, neg) || hasPhrase(secondaryNorm, neg)) {
            score -= 55;
            break;
          }
        }
      }

      // Disambiguate URL fields when input type=url
      if (inputType === "url" && rule.key.startsWith("links.") && score > 0) {
        score += 10;
      }

      // "Name" bare field shouldn't override an open textarea
      if (
        tagName === "textarea" &&
        (rule.key === "personal.fullName" || rule.key === "personal.firstName")
      ) {
        score -= 40;
      }

      if (score > bestScore) {
        bestScore = score;
        bestKey = rule.key;
      }
    }

    // Disambiguate split DOB Day / Month / Year selects when parent/context mentions DOB
    const hasDobContext =
      hasPhrase(allNorm, "date of birth") ||
      hasPhrase(allNorm, "dob") ||
      hasPhrase(allNorm, "birth date") ||
      hasPhrase(allNorm, "birthday");

    if (hasDobContext && bestScore < 45) {
      if (hasPhrase(primaryNorm, "day") || hasPhrase(primaryNorm, "dd") || hasPhrase(secondaryNorm, "dd")) {
        bestKey = "personal.dobDay";
        bestScore = 54;
      } else if (
        hasPhrase(primaryNorm, "month") ||
        hasPhrase(primaryNorm, "mm") ||
        hasPhrase(secondaryNorm, "mm")
      ) {
        bestKey = "personal.dobMonth";
        bestScore = 54;
      } else if (
        hasPhrase(primaryNorm, "year") ||
        hasPhrase(primaryNorm, "yyyy") ||
        hasPhrase(secondaryNorm, "yyyy")
      ) {
        bestKey = "personal.dobYear";
        bestScore = 54;
      }
    }

    // Disambiguate bare "start date" / "end date" / "year" when section context is clear
    if (bestScore < 25 && sectionCat === "education") {
      if (hasPhrase(allNorm, "start") || hasPhrase(allNorm, "from")) {
        bestKey = "education.startYear";
        bestScore = 36;
      } else if (
        hasPhrase(allNorm, "end") ||
        hasPhrase(allNorm, "to") ||
        hasPhrase(allNorm, "graduation")
      ) {
        bestKey = "education.gradYear";
        bestScore = 38;
      }
    }

    if (!bestKey || bestScore < 25) {
      return { key: null, score: bestScore, confidence: "none" };
    }

    const confidence = bestScore >= 45 ? "high" : "unsure";
    return { key: bestKey, score: bestScore, confidence };
  }

  /**
   * Parse explicit numeric index from field attributes if present (e.g. education[1], school_2).
   */
  function extractExplicitIndex(desc) {
    const raw = [desc?.name, desc?.id, desc?.dataAttributesText].filter(Boolean).join(" ");
    if (!raw) return null;

    const patterns = [
      /\[(\d+)\]/,
      /(?:edu|education|exp|experience|work|proj|project)[_\-.\s[]+(\d+)\b/i,
      /--(\d+)--/,
      /_(\d+)_/,
      /-(\d+)-/
    ];

    for (const re of patterns) {
      const m = raw.match(re);
      if (m) {
        const num = Number.parseInt(m[1], 10);
        if (Number.isFinite(num) && num >= 0 && num <= 20) {
          return num;
        }
        return null;
      }
    }
    return null;
  }

  function parseDateParts(rawDate) {
    const parts = readDateParts(rawDate);
    if (!parts || Number(parts.year) === 0) return null;
    if (!parts.month) return parts;
    const iso = [parts.year, parts.month, parts.day].join("-");
    const date = new Date(iso + "T00:00:00Z");
    return Number.isFinite(+date) && date.toISOString().slice(0, 10) === iso ? parts : null;
  }

  function readDateParts(rawDate) {
    const val = String(rawDate || "").trim();
    if (!val) return null;

    // YYYY-MM-DD
    let m = val.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) {
      return { year: m[1], month: m[2].padStart(2, "0"), day: m[3].padStart(2, "0") };
    }

    // YYYY-MM
    m = val.match(/^(\d{4})-(\d{1,2})$/);
    if (m) {
      return { year: m[1], month: m[2].padStart(2, "0"), day: "01" };
    }

    // DD/MM/YYYY or DD-MM-YYYY
    m = val.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (m) {
      const first = Number(m[1]);
      const second = Number(m[2]);
      if (first > 12) {
        return { year: m[3], month: m[2].padStart(2, "0"), day: m[1].padStart(2, "0") };
      }
      if (second > 12) {
        return { year: m[3], month: m[1].padStart(2, "0"), day: m[2].padStart(2, "0") };
      }
      return { year: m[3], month: m[2].padStart(2, "0"), day: m[1].padStart(2, "0") };
    }

    // YYYY only
    m = val.match(/^(\d{4})$/);
    if (m) {
      return { year: m[1], month: "", day: "" };
    }

    return null;
  }

  function formatDateForInput(rawDate, desc = {}, dateFormat = "YYYY-MM-DD") {
    const val = String(rawDate || "").trim();
    if (!val) return "";
    const parts = parseDateParts(val);
    if (!parts) return "";

    const inputType = String(desc?.type || "").toLowerCase();
    const placeholder = [desc.placeholder,desc.hint,desc.pattern].join(" ").trim().toLowerCase();

    if (inputType === "date") {
      if (!parts.month || !parts.day) return "";
      return `${parts.year}-${parts.month}-${parts.day}`;
    }
    if (inputType === "month") {
      if (!parts.month) return "";
      return `${parts.year}-${parts.month}`;
    }
    if (
      inputType === "number" ||
      /^\s*yyyy\s*$/i.test(placeholder) ||
      placeholder.includes("year")
    ) {
      return parts.year;
    }

    if (!parts.month || !parts.day) {
      return parts.month ? `${parts.month}/${parts.year}` : parts.year;
    }

    const format = placeholder.match(/(?:dd[/-]?mm[/-]?yyyy|mm[/-]?dd[/-]?yyyy|yyyy[/-]?mm[/-]?dd)/)?.[0];
    if (format) {
      const formatted = format.replace("yyyy",parts.year).replace("mm",parts.month).replace("dd",parts.day);
      return desc.maxLength === 8 ? formatted.replace(/[/-]/g,"") : formatted;
    }
    if(desc.maxLength===8 || /\{8\}/.test(desc.pattern)) return parts.day+parts.month+parts.year;
    if (/\{2\}[-/]\S+\{2\}[-/]\S+\{4\}/.test(desc.pattern)) return [parts.day,parts.month,parts.year].join(desc.pattern.includes("/")?"/":"-");
    if (placeholder.includes("mm/yyyy")) {
      return `${parts.month}/${parts.year}`;
    }

    if (dateFormat === "DD/MM/YYYY") {
      return `${parts.day}/${parts.month}/${parts.year}`;
    }
    if (dateFormat === "MM/DD/YYYY") {
      return `${parts.month}/${parts.day}/${parts.year}`;
    }
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  function splitPhone(rawPhone, countryName) {
    let raw = String(rawPhone || "").trim();
    if (!raw) return { countryCode: "", national: "" };

    const countryNorm = normalizeText(countryName);
    const inferredCode = Object.hasOwn(COUNTRY_DIAL_CODES,countryNorm) ? COUNTRY_DIAL_CODES[countryNorm] : "";
    const inferredDigits = inferredCode.replace(/^\+/, "");

    // Normalize leading international "00" prefix into "+"
    const iddMatch = raw.match(/^00[\s\-().]*(\d[\d\s\-().]*)$/);
    if (iddMatch) {
      raw = `+${iddMatch[1]}`;
    }

    if (raw.startsWith("+")) {
      const allDigits = raw.slice(1).replace(/\D/g, "");
      if (!allDigits) return { countryCode: "", national: "" };

      let codeDigits = "";
      const candidateMatches = [];
      for (let len = 3; len >= 1; len -= 1) {
        if (allDigits.length > len + 4) {
          const prefix = allDigits.slice(0, len);
          if (ITU_CALLING_CODES.has(prefix)) {
            candidateMatches.push(prefix);
          }
        }
      }

      if (inferredDigits && candidateMatches.includes(inferredDigits)) {
        codeDigits = inferredDigits;
      } else if (candidateMatches.length > 0) {
        codeDigits = candidateMatches[0];
      } else {
        const sepMatch = raw.match(/^\+(\d{1,3})[\s\-().]+(.+)$/);
        if (sepMatch) {
          codeDigits = sepMatch[1];
        }
      }

      if (codeDigits) {
        let national = allDigits.slice(codeDigits.length);
        if (national.startsWith("0") && national.length > 7) {
          national = national.slice(1);
        }
        return { countryCode: `+${codeDigits}`, national };
      }

      return { countryCode: inferredCode, national: allDigits };
    }

    let digitsOnly = raw.replace(/\D/g, "");
    if (digitsOnly.startsWith("0") && digitsOnly.length >= 10) {
      digitsOnly = digitsOnly.slice(1);
    }
    return { countryCode: inferredCode, national: digitsOnly || raw };
  }

  function resolveNameParts(personal) {
    const first = String(personal?.firstName || "").trim();
    const last = String(personal?.lastName || "").trim();
    const full = String(personal?.fullName || "").trim();

    if (first || last) {
      return {
        firstName: first || (full ? full.split(/\s+/)[0] : ""),
        lastName: last || (full && full.includes(" ") ? full.split(/\s+/).slice(1).join(" ") : ""),
        fullName: full || [first, String(personal?.middleName || "").trim(), last].filter(Boolean).join(" ")
      };
    }

    if (full) {
      const tokens = full.split(/\s+/).filter(Boolean);
      return {
        firstName: tokens[0] || "",
        lastName: tokens.length > 1 ? tokens.slice(1).join(" ") : "",
        fullName: full
      };
    }

    return { firstName: "", lastName: "", fullName: "" };
  }

  function profileUrl(raw,key) {
    if (!raw || typeof raw!=="string" || /^(null|undefined|\[object Object\])$/i.test(raw.trim())) return "";
    try {
      const url=new URL("https://"+raw.trim().replace(/^https?:\/\//i,""));
      if (url.username || url.password || !url.hostname.includes(".")) return "";
      const domains={linkedin:["linkedin.com"],github:["github.com"],leetcode:["leetcode.com"],twitter:["twitter.com","x.com"]};
      if (domains[key] && !domains[key].some(d=>url.hostname===d||url.hostname.endsWith("."+d))) return "";
      return "https://"+raw.trim().replace(/^https?:\/\//i,"");
    } catch {return "";}
  }

  function workAuthorizationAnswer(value, desc) {
    const label = normalizeText([desc.labelText, desc.ariaLabel, desc.ariaLabelledByText].join(" "));
    const prompt = label || normalizeText([desc.name, desc.id, desc.parentText, desc.placeholder].join(" "));
    const status = normalizeText(value);
    const sponsorship = /\bsponsorship\b/.test(prompt);
    const authorization = /\b(authori[sz](ed|ation)|eligible to work|right to work|work permit)\b/.test(prompt);
    const binary = desc.type === "checkbox" || desc.options?.some(o => /^(yes|no)\b/i.test(o.text));
    const authorized = ["authorized no sponsorship needed", "authorized", "authorised", "yes"].includes(status);
    // A visa category alone says nothing about future sponsorship or current eligibility.
    if (sponsorship && !authorization) {
      if (/\b(no|not|without|never)\b/.test(prompt)) return "";
      if (authorized || status === "no sponsorship needed") return "No";
      if (/^requires? (visa )?sponsorship$/.test(status)) return "Yes";
      return "";
    }
    if (binary || /\b(are you|can you|do you|is the applicant)\b/.test(prompt)) {
      if (sponsorship || /\b(no|not|without|never)\b/.test(prompt)) return "";
      if (authorized) return "Yes";
      if (["no","not authorized","not authorised"].includes(status)) return "No";
      return "";
    }
    return value;
  }

  function resolveValueForMatch(key, sectionIndex, profile, desc, contextFlags, settings) {
    if (!profile || !key) return "";
    const p = profile;
    const personal = p.personal || {};
    const links = p.links || {};
    const prefs = p.preferences || {};
    const names = resolveNameParts(personal);

    if (key==="yearsExperience") {
      const now=new Date();
      const periods=(p.experience||[]).map(x=>[Date.parse(x.startDate),x.current?+now:Date.parse(x.endDate)])
        .filter(([start,end])=>end>start && start<now).sort((a,b)=>a[0]-b[0]);
      if (!periods.length) return "";
      let duration=0,until=0;
      for (const [start,end] of periods) {
        duration+=Math.max(0,Math.min(+now,end)-Math.max(until,start));
        until=Math.max(until,end);
      }
      const years=Math.floor(duration/31556952000);
      return desc.options?.find(o=>{
        const range=o.text.match(/(\d+)\s*[-\u2013]\s*(\d+)/);
        return range && years>=+range[1] && years<=+range[2];
      })?.text||String(years);
    }
    if (key === "personal.preferredName") return personal.preferredName || names.firstName;
    if(key==="preferences.noticePeriod" && ["date","month"].includes(desc.type)) return "";
    if (key === "preferences.availableFrom") {
      const date=prefs.availableFrom;
      if (!date) return ["date","month"].includes(desc.type) ? "" : prefs.noticePeriod || "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date) return "";
      return formatDateForInput(date,desc,settings?.dateFormat);
    }
    if (key === "personal.firstName") return names.firstName;
    if (key === "personal.lastName") return names.lastName;
    if (key === "personal.fullName") return names.fullName;

    if (key === "personal.phoneCountryCode") {
      return splitPhone(personal.phone, personal.country).countryCode;
    }
    if (key === "personal.phone") {
      const parts = splitPhone(personal.phone, personal.country);
      const placeholder = String(desc?.placeholder || "");
      const maxLen = Number(desc?.maxLength || 0);
      const wantsLocalOnly =
        contextFlags?.hasPhoneCountryCodeField || autocompleteTokens(desc).at(-1)==="tel-national" ||
        /\{10\}/.test(desc.pattern) || /\+\d{1,3}\s*$/.test(desc.siblingText) ||
        (maxLen > 0 && maxLen <= 11) ||
        (/^\(?\d{3}\)?[\s-]?\d{3}/.test(placeholder) && !placeholder.includes("+")) ||
        normalizeText(desc?.placeholder).includes("10 digit");
      if (wantsLocalOnly && parts.national) {
        return parts.national;
      }
      return personal.phone || "";
    }

    if (key === "personal.dob") {
      return formatDateForInput(personal.dob, desc, settings?.dateFormat);
    }
    if (key === "personal.dobDay") {
      const parts = parseDateParts(personal.dob);
      return parts?.day ? String(Number(parts.day)) : "";
    }
    if (key === "personal.dobMonth") {
      const parts = parseDateParts(personal.dob);
      return parts ? parts.month : "";
    }
    if (key === "personal.dobYear") {
      const parts = parseDateParts(personal.dob);
      return parts ? parts.year : "";
    }

    if (key === "tenthPercentage") return p.tenthPercentage || "";
    if (key === "twelfthPercentage") return p.twelfthPercentage || "";
    if (key === "skills") {
      return Array.isArray(p.skills) ? p.skills.join(", ") : "";
    }

    if (key.startsWith("personal.")) {
      return personal[key.slice("personal.".length)] || "";
    }
    if (key.startsWith("links.")) {
      return profileUrl(links[key.slice(6)],key.slice(6));
    }
    if (key.startsWith("preferences.")) {
      const prefKey = key.slice("preferences.".length);
      const val = prefs[prefKey] || "";
      if (prefKey === "workAuthorization" && val) {
        return workAuthorizationAnswer(val, desc);
      }
      return val;
    }

    if (key.startsWith("education.")) {
      const subKey = key.slice("education.".length);
      const item = Array.isArray(p.education) ? p.education[sectionIndex] : null;
      if (!item) return "";
      if(subKey==="gradMonth") return parseDateParts(item.gradYear)?.month||"";
      if(subKey==="gradYear" && desc.type==="select") return parseDateParts(item.gradYear)?.year||"";
      if (subKey === "startYear" || subKey === "gradYear") {
        return formatDateForInput(item[subKey], desc, settings?.dateFormat);
      }
      return item[subKey] || "";
    }

    if (key.startsWith("experience.")) {
      const subKey = key.slice("experience.".length);
      const item = Array.isArray(p.experience) ? p.experience[sectionIndex] : null;
      if (!item) return "";
      if (subKey === "current") return item.current;
      if (subKey === "startDate" || subKey === "endDate") {
        if (subKey === "endDate" && item.current) return "";
        return formatDateForInput(item[subKey], desc, settings?.dateFormat);
      }
      return item[subKey] || "";
    }

    if (key.startsWith("projects.")) {
      const subKey = key.slice("projects.".length);
      const item = Array.isArray(p.projects) ? p.projects[sectionIndex] : null;
      return subKey==="link"?profileUrl(item?.link):item?.[subKey]||"";
    }

    return "";
  }

  /**
   * Match all candidate descriptors against a user profile in DOM order, resolving
   * repeatable section indices (education[0..n], experience[0..n], projects[0..n]).
   */
  function matchFields(descriptors, profile, settings = {}) {
    const rawMatches = descriptors.map((desc) => {
      const ignoreCheck = isIgnoredDescriptor(desc);
      if (ignoreCheck.ignored) {
        return {
          desc,
          ignored: true,
          ignoreReason: ignoreCheck.reason,
          isOpenQuestion: false,
          key: null,
          score: 0,
          confidence: "none"
        };
      }

      if (isOpenQuestionDescriptor(desc)) {
        return {
          desc,
          ignored: false,
          ignoreReason: null,
          isOpenQuestion: true,
          key: null,
          score: 0,
          confidence: "none"
        };
      }

      const scored = desc.skillGroup ? {key:"skills",confidence:"high",score:90} : scoreDescriptor(desc);
      return {
        desc,
        ignored: false,
        ignoreReason: null,
        isOpenQuestion: false,
        key: scored.key,
        score: scored.score,
        confidence: scored.confidence
      };
    });

    const hasPhoneCountryCodeField = rawMatches.some(
      (m) => m.key === "personal.phoneCountryCode"
    );

    // Determine whether explicit indices in repeatable groups are 0-based or 1-based
    const groupZeroBased = { education: false, experience: false, projects: false };
    for (const item of rawMatches) {
      if (!item.key) continue;
      const group = item.key.split(".")[0];
      if (group in groupZeroBased) {
        const expIdx = extractExplicitIndex(item.desc);
        if (expIdx === 0) {
          groupZeroBased[group] = true;
        }
      }
    }

    const groupState = {
      education: { index: 0, seenSubKeys: new Set() },
      experience: { index: 0, seenSubKeys: new Set() },
      projects: { index: 0, seenSubKeys: new Set() }
    };

    return rawMatches.map((item) => {
      if (item.ignored || item.isOpenQuestion || !item.key) {
        return {
          ...item,
          sectionIndex: 0,
          value: "",
          action: item.ignored
            ? "ignore"
            : item.isOpenQuestion
            ? "open_question"
            : item.desc?.isRequired
            ? "missed"
            : "unmatched"
        };
      }

      const [group, subKey] = item.key.split(".");
      let sectionIndex = 0;

      if (group in groupState) {
        const explicitIdx = extractExplicitIndex(item.desc);
        const candidateIdx =
          explicitIdx !== null
            ? groupZeroBased[group]
              ? explicitIdx
              : Math.max(0, explicitIdx - 1)
            : null;

        if (candidateIdx !== null && candidateIdx < (profile?.[group]?.length||0)) {
          sectionIndex = candidateIdx;
          groupState[group].index = sectionIndex;
          groupState[group].seenSubKeys.add(subKey);
        } else {
          if (groupState[group].seenSubKeys.has(subKey)) {
            groupState[group].index += 1;
            groupState[group].seenSubKeys = new Set([subKey]);
          } else {
            groupState[group].seenSubKeys.add(subKey);
          }
          sectionIndex = groupState[group].index;
        }
      }

      if (group==="experience" && /\bcurrent (?:job )?(company|role|title|employer)\b/.test(normalizeText([item.desc.labelText,item.desc.ariaLabel,item.desc.ariaLabelledByText,item.desc.name].join(" ")))) {
        sectionIndex=profile?.experience?.findIndex(x=>x.current)??-1;
      }
      let value = resolveValueForMatch(
        item.key,
        sectionIndex,
        profile,
        item.desc,
        { hasPhoneCountryCodeField },
        settings
      );

      const d=item.desc;
      if (typeof value==="string") {
        value=value.trim();
        if (/^(null|undefined|\[object Object\])$/i.test(value)) value="";
        if(d.type==="number" && /CTC$/.test(item.key)) value=value.replace(/[\p{Sc},\s]/gu,"");
        if(d.tagName==="textarea" && d.maxLength>0 && value.length>d.maxLength){
          const cut=value.slice(0,d.maxLength);
          value=(/\s/.test(value[d.maxLength])?cut:cut.replace(/\S+$/,"")).trimEnd();
          item.confidence="unsure";
          item.reason="Shortened to a whole word";
        }
      }
      if(d.skillGroup) value=profile?.skills?.some(x=>x.toLowerCase()===(d.labelText||d.ariaLabel||"").trim().toLowerCase())?true:"";
      if(value && ["personal.dobMonth","education.gradMonth"].includes(item.key) && d.options){
        const month=new Date(2000,+value-1,1).toLocaleString("en",{month:"long"});
        value=d.options.find(o=>[month,month.slice(0,3),String(+value),value].includes(o.text))?.text||value;
      }
      if(item.key==="education.cgpa" && value){
        const scale=text=>/\%/.test(text)?100:Number(text.match(/(?:\/|out of)\s*(10|4)\b/i)?.[1]);
        const target=scale([d.labelText,d.ariaLabel,d.placeholder].join(" ")), source=scale(value);
        if(target && source && Number.isFinite(parseFloat(value))) value=String(+((parseFloat(value)*target/source).toFixed(2)));
        else if(target && !source && !(target===10 && +value>4 && +value<=10)) item.confidence="unsure";
      }
      const hasProfileValue =
        typeof value === "boolean" ? true : String(value || "").trim().length > 0;

      // Never treat workAuthorization boolean-like flips as high confidence if original profile value was ambiguous
      let confidence = item.confidence;
      if (
        item.key === "preferences.workAuthorization" &&
        hasProfileValue &&
        confidence === "high"
      ) {
        const valNorm = normalizeText(String(value));
        if (!["yes", "no", "authorized", "citizen"].some((t) => valNorm.includes(t))) {
          confidence = "unsure";
        }
      }

      return {
        ...item,
        sectionIndex,
        value,
        hasProfileValue,
        confidence,
        action: hasProfileValue
          ? "fill"
          : item.desc?.isRequired || item.key==="preferences.availableFrom"
          ? "missed"
          : "no_profile_value"
      };
    });
  }

  /**
   * Match a profile value to the best <select>, radio, or custom combobox option.
   */
  function findBestOptionMatch(profileValue, options) {
    if (profileValue === undefined || profileValue === null) return null;
    const targetRaw = String(profileValue).trim();
    if (!targetRaw || !Array.isArray(options) || options.length === 0) return null;

    const targetLower = targetRaw.toLowerCase();
    const targetNorm = normalizeText(targetRaw);
    const targetSynonyms = SYNONYM_LOOKUP.get(targetNorm);
    const targetTokens = new Set(targetNorm.split(" ").filter((t) => t.length > 1));

    let best = null;
    let bestScore = 0;

    for (let i = 0; i < options.length; i += 1) {
      const opt = options[i];
      if (!opt || opt.disabled) continue;

      const optTextRaw = String(opt.text ?? opt.label ?? "").trim();
      const optValRaw = String(opt.value ?? "").trim();
      const optTextLower = optTextRaw.toLowerCase();
      const optValLower = optValRaw.toLowerCase();

      // Skip placeholder options like "Select...", "Choose one", "--"
      if (
        optValRaw === "" &&
        (!optTextLower ||
          /^(select|choose|please select|--|none selected)/.test(optTextLower))
      ) {
        continue;
      }

      // Check for negation before trusting an option's machine-readable value.
      const optTextNorm = normalizeText(optTextRaw);
      // A word inside a long status is not a yes/no answer.
      if (/^(yes|no)$/.test(optTextNorm) &&
          targetSynonyms !== SYNONYM_LOOKUP.get(optTextNorm)) continue;
      if (targetSynonyms === SYNONYM_LOOKUP.get("yes") &&
          /\b(no|not|never|unwilling|unauthorized)\b/.test(optTextNorm) &&
          !/^yes\b/.test(optTextNorm)) continue;
      if (targetSynonyms === SYNONYM_LOOKUP.get("no") && /^yes\b/.test(optTextNorm)) continue;

      if(targetNorm==="no" && /^not applicable/.test(optTextNorm)) continue;
      if(targetNorm==="india" && optTextNorm==="indiana") continue;
      if(targetNorm==="male" && optTextNorm==="female") continue;
      let score = 0;
      if(regions.get(targetNorm)===optTextNorm || regions.get(optTextNorm)===targetNorm) score=88;
      else if(/^\+\d+$/.test(targetRaw) && optTextRaw.match(/\+\d+/)?.[0]===targetRaw) score=98;
      else if (optTextLower && optTextLower === targetLower) {
        score = 100;
      } else if (optValLower && optValLower === targetLower) {
        score = 96;
      } else {
        const optValNorm = normalizeText(optValRaw);

        if (optTextNorm && optTextNorm === targetNorm) {
          score = 92;
        } else if (optValNorm && optValNorm === targetNorm) {
          score = 90;
        } else if (
          targetSynonyms &&
          (targetSynonyms.has(optTextNorm) || targetSynonyms.has(optValNorm))
        ) {
          score = 86;
        } else if (
          optTextNorm &&
          targetNorm &&
          (hasPhrase(" " + optTextNorm + " ", targetNorm) ||
            hasPhrase(" " + targetNorm + " ", optTextNorm))
        ) {
          const lenRatio =
            Math.min(optTextNorm.length, targetNorm.length) /
            Math.max(optTextNorm.length, targetNorm.length);
          score = 60 + Math.round(lenRatio * 20);
        } else if (targetTokens.size > 0 && optTextNorm) {
          const optTokens = optTextNorm.split(" ").filter((t) => t.length > 1);
          const overlap = optTokens.filter((t) => targetTokens.has(t)).length;
          if (overlap > 0) {
            const union = new Set([...targetTokens, ...optTokens]).size;
            score = Math.round((overlap / union) * 75);
          }
        }
      }

      if (score > bestScore) {
        bestScore = score;
        best = { index: i, option: opt, score };
      }
    }

    return best && bestScore >= 52 ? best : null;
  }

  /**
   * Extract likely company and role from page title / heading / hostname for
   * open-ended placeholders ({company}, {role}) and application logging.
   */
  function extractJobContext(title = "", url = "", heading = "") {
    let company = "";
    let role = "";

    const rawTitle = String(title || "").trim();
    const cleanTitle = rawTitle
      .replace(
        /\s*[-–—|•·]\s*(?:Greenhouse|Lever|Workday|Ashby|SmartRecruiters|Jobvite|iCIMS|Internshala|LinkedIn|Naukri|Indeed|Jobs|Careers|Apply)\b.*$/i,
        ""
      )
      .trim();

    // Pattern: "Role at Company"
    let m = cleanTitle.match(/^(.+?)\s+(?:at|@)\s+(.+)$/i);
    if (m) {
      role = m[1].replace(/^apply\s+(?:for|to)\s+/i, "").trim();
      company = m[2].trim();
    } else {
      // Pattern: "Company - Role" or "Role - Company"
      const parts = cleanTitle.split(/\s*[-–—|:]\s*/).map((s) => s.trim()).filter(Boolean);
      if (parts.length >= 2) {
        const looksLikeRole = (str) =>
          /\b(intern|internship|engineer|developer|designer|analyst|manager|scientist|architect|associate|consultant|trainee|sde|swe|fellow)\b/i.test(
            str
          );
        if (looksLikeRole(parts[0]) && !looksLikeRole(parts[1])) {
          role = parts[0].replace(/^apply\s+(?:for|to)\s+/i, "").trim();
          company = parts[1];
        } else if (looksLikeRole(parts[1]) && !looksLikeRole(parts[0])) {
          company = parts[0];
          role = parts[1].replace(/^apply\s+(?:for|to)\s+/i, "").trim();
        } else {
          company = parts[0];
          role = parts[1];
        }
      } else if (cleanTitle) {
        role = cleanTitle.replace(/^apply\s+(?:for|to)\s+/i, "").trim();
      }
    }

    if (!role && heading) {
      role = String(heading).trim().slice(0, 80);
    }

    if (!company && url) {
      try {
        const parsed = new URL(url);
        const hostname = parsed.hostname.toLowerCase();
        if (hostname && hostname !== "localhost" && !/^\d+(?:\.\d+){3}$/.test(hostname)) {
          const rawParts = hostname.split(".").filter(Boolean);
          if (rawParts.length >= 2) {
            const atsHosts = new Set([
              "greenhouse",
              "lever",
              "myworkdayjobs",
              "ashbyhq",
              "workable",
              "smartrecruiters",
              "bamboohr",
              "internshala",
              "naukri",
              "linkedin"
            ]);
            const genericLabels = new Set([
              "www",
              "careers",
              "career",
              "jobs",
              "job",
              "apply",
              "boards",
              "job-boards",
              "hire",
              "hiring",
              "talent",
              "recruiting",
              "app",
              "portal"
            ]);
            const firstSeg = parsed.pathname.split("/").filter(Boolean)[0] || "";
            const atsIndex = rawParts.findIndex((p) => atsHosts.has(p));

            if (atsIndex !== -1) {
              if (
                firstSeg &&
                firstSeg.length > 1 &&
                !/^(jobs|careers|apply|en-us|v\d+)$/i.test(firstSeg)
              ) {
                company = firstSeg.replace(/[-_]+/g, " ");
              } else if (atsIndex > 0 && !genericLabels.has(rawParts[0])) {
                company = rawParts[0].replace(/[-_]+/g, " ");
              }
            } else {
              const tldCount =
                rawParts.length >= 3 &&
                rawParts[rawParts.length - 1].length === 2 &&
                /^(co|com|org|net|ac|gov|edu)$/.test(rawParts[rawParts.length - 2])
                  ? 2
                  : 1;
              const nonTld = rawParts.slice(0, rawParts.length - tldCount);
              while (nonTld.length > 1 && genericLabels.has(nonTld[0])) {
                nonTld.shift();
              }
              const registrable = nonTld[nonTld.length - 1];
              if (registrable && !genericLabels.has(registrable)) {
                company = registrable.replace(/[-_]+/g, " ");
              }
            }
          }
          if (company) {
            company = company.replace(/\b\w/g, (ch) => ch.toUpperCase());
          }
        }
      } catch (_) {
        // Ignore invalid URL
      }
    }

    return { company, role };
  }

  function applyAnswerPlaceholders(template, context = {}) {
    const text = String(template || "");
    const company = String(context.company || "").trim();
    const role = String(context.role || "").trim();
    return text.replace(/\{(company|role)\}/gi, (token, name) =>
      (name.toLowerCase() === "company" ? company : role) || token);
  }

  const exported = {
    normalizeText,
    isIgnoredDescriptor,
    isOpenQuestionDescriptor,
    scoreDescriptor,
    matchFields,
    findBestOptionMatch,
    parseDateParts,
    formatDateForInput,
    splitPhone,
    resolveNameParts,
    extractJobContext,
    applyAnswerPlaceholders
  };

  globalThis.AutofillMatcher = exported;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})();
