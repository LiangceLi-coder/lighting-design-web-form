import React, { useEffect, useRef, useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { apiUrl, sportsAreas } from "../form";

const sportsAreaOptions = [
  "Aquatic Centres",
  "Baseball/Softball",
  "Bowling Greens",
  "Cricket",
  "Hockey",
  "Football (All Codes)",
  "Multi Purpose Sports Hall",
  "External Carpark",
  "Tennis",
  "Internal Carpark",
  "Squash",
  "Netball/Basketball",
  "Other Areas [PLEASE SPECIFY]",
  "Commercial Office - Ceiling",
  "Commercial Office - Task",
  "Commercial - Common Areas",
  "Multi-Residential",
  "Industrial - High Bay",
  "Industrial - Low Bay",
  "Education - Classroom",
  "Education - Lecture Theatres",
  "Medical - Clean Room",
  "Sports Lighting - Recreational",
  "Sports Lighting - Training",
  "Sports Lighting - Professional",
];

export default function Step2Transport({ onNext, onBack }) {
  const {
    register,
    trigger,
    setValue,
    getValues,
    control,
    formState: { errors },
  } = useFormContext();

  const [searchResults, setSearchResults] = useState([]);
  const [selectedOpportunity, setSelectedOpportunity] = useState(() => {
    const id = getValues("opportunityId");
    const name = getValues("opportunitySearchName");
    return id && name ? { id, name } : null;
  });
  const [isSearching, setIsSearching] = useState(false);
  const [searchKeyword, setSearchKeyword] = useState(
    () => getValues("opportunitySearchName") || ""
  );
  const [searchError, setSearchError] = useState("");
  const [isAdvancing, setIsAdvancing] = useState(false);
  const isAdvancingRef = useRef(false);

  const linkToOpportunity = useWatch({ control, name: "linkToOpportunity" });
  const opportunityExists = useWatch({ control, name: "opportunityExists" });
  const selectedAreaType = useWatch({ control, name: "dropdown" });

  useEffect(() => {
    const term = searchKeyword.trim();
    setSearchResults([]);
    setSearchError("");
    if (linkToOpportunity !== "Yes" || opportunityExists !== "Yes" ||
        selectedOpportunity || term.length < 2) {
      setIsSearching(false);
      return;
    }
    const controller = new AbortController();
    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(apiUrl("opportunities?q=" + encodeURIComponent(term)), {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]),
        });
        const data = await res.json();
        if (controller.signal.aborted) return;
        if (res.ok && Array.isArray(data)) setSearchResults(data);
        else setSearchError(data?.message || "Unable to search opportunities. Please try again.");
      } catch {
        if (!controller.signal.aborted) setSearchError("Unable to search opportunities. Please try again.");
      } finally {
        if (!controller.signal.aborted) setIsSearching(false);
      }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [linkToOpportunity, opportunityExists, searchKeyword, selectedOpportunity]);

  const businessdivision = ["Haneco", "Lucesco", "Kasta"];

  const handleNextClick = async () => {
    if (isAdvancingRef.current) return;
    isAdvancingRef.current = true;
    setIsAdvancing(true);

    const fieldsToValidate = [
      "contractor",
      "activeTender",
      "linkToOpportunity",
      "salesTerritory",
      "estimatedValue",
      "estimatedSupplyDate",
      "dropdown",
    ];

    if (sportsAreas.includes(selectedAreaType)) {
      fieldsToValidate.push("sportsArea");
    }

    if (linkToOpportunity === "Yes") {
      fieldsToValidate.push("opportunityExists");

      if (opportunityExists === "Yes") {
        fieldsToValidate.push("opportunityId");
      } else if (opportunityExists === "No") {
        fieldsToValidate.push(
          "businessdivision",
          "opportunityname",
          "closedate",
          "stage",
          "probability"
        );
      }
    }

    const isValid = await trigger(fieldsToValidate, { shouldFocus: true });
    if (!isValid) {
      isAdvancingRef.current = false;
      setIsAdvancing(false);
      return;
    }

    onNext();
  };

  return (
    <div className="form-page">
      <div className="form-panel animate-fade">
        <h2 className="section-title">Step 2 Sales-related Information</h2>

        <div>
          <label>
            Contractor <span className="badge-required">Required</span>
          </label>
          <input type="text" {...register("contractor", { required: true, validate: (v) => !!v.trim() })} />
          {errors.contractor && (
            <p className="text-red-500 text-sm">This field is required</p>
          )}
        </div>

        <div>
          <label>
            Active Tender <span className="badge-required">Required</span>
          </label>
          <div className="form-grid grid-2">
            <label>
              <input type="radio" value="Yes" {...register("activeTender", { required: true })} />
              Yes
            </label>
            <label>
              <input type="radio" value="No" {...register("activeTender", { required: true })} />
              No
            </label>
          </div>
          {errors.activeTender && (
            <p className="text-red-500 text-sm">This field is required</p>
          )}
        </div>

        <div>
          <label>
            Link to Salesforce Opportunity <span className="badge-required">Required</span>
          </label>
          <div className="form-grid grid-2">
            <label>
              <input type="radio" value="Yes" {...register("linkToOpportunity", { required: true })} />
              Yes
            </label>
            <label>
              <input type="radio" value="No" {...register("linkToOpportunity", { required: true })} />
              No
            </label>
          </div>
          {errors.linkToOpportunity && (
            <p className="text-red-500 text-sm">This field is required</p>
          )}
        </div>

        {linkToOpportunity === "Yes" && (
          <div className="form-grid">
            <div>
              <label>The opportunity is existing</label>
              <select {...register("opportunityExists", { required: true })}>
                <option value="" className="text-gray-400">
                  Select option
                </option>
                <option value="Yes">Yes</option>
                <option value="No">No, create a new opportunity</option>
              </select>
              {errors.opportunityExists && (
                <p className="text-red-500 text-sm">This field is required</p>
              )}
            </div>

            {opportunityExists === "Yes" && (
              <div className="relative">
                <label>Search Opportunity</label>
                <div>
                  <input
                    type="text"
                    placeholder="Type keyword to search..."
                    value={searchKeyword}
                    onChange={(e) => {
                      const keyword = e.target.value;
                      setSearchKeyword(keyword);
                      setValue("opportunitySearchName", keyword);
                      setSearchResults([]);
                      setSelectedOpportunity(null);
                      setValue("opportunityId", "");
                    }}
                  />
                </div>

                {isSearching && (
                  <div className="search-loading">
                    <span className="loading-spinner" aria-label="Loading" />
                    <span>Searching opportunities...</span>
                  </div>
                )}

                {searchResults.length > 0 && (
                  <div className="absolute z-10 bg-white border border-gray-200 w-full rounded-xl mt-2 max-h-64 overflow-y-auto shadow-lg">
                    {searchResults.map((opp) => (
                      <button type="button"
                        key={opp.id}
                        className="p-3 hover:bg-gray-100 cursor-pointer w-full text-left"
                        onClick={() => {
                          setValue("opportunityId", opp.id, { shouldValidate: true });
                          setValue("opportunitySearchName", opp.name);
                          setSelectedOpportunity(opp);
                          setSearchKeyword(opp.name);
                          setSearchResults([]);
                        }}
                      >
                        <p className="font-medium text-gray-900">{opp.name}</p>
                        <p className="text-sm text-gray-500">
                          Stage: {opp.stageName} · Close: {opp.closeDate}
                        </p>
                      </button>
                    ))}
                  </div>
                )}

                {searchError && <div className="search-empty">{searchError}</div>}

                {!isSearching &&
                  !searchError &&
                  !selectedOpportunity &&
                  searchKeyword.trim().length >= 2 &&
                  searchResults.length === 0 && (
                  <div className="search-empty">No Opportunity</div>
                )}

                {selectedOpportunity && (
                  <div className="mt-3 p-3 bg-gray-50 rounded-xl border border-gray-200">
                    <p className="font-semibold">Selected Opportunity:</p>
                    <p className="text-sm text-gray-700">{selectedOpportunity.name}</p>
                    <p className="text-xs text-gray-500">ID: {selectedOpportunity.id}</p>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedOpportunity(null);
                        setSearchKeyword("");
                        setValue("opportunityId", "");
                        setValue("opportunitySearchName", "");
                      }}
                      className="btn-outline"
                    >
                      Remove
                    </button>
                  </div>
                )}

                <input type="hidden" {...register("opportunityId", { required: true })} />
                {errors.opportunityId && (
                  <p className="text-red-500 text-sm mt-1">This field is required</p>
                )}
              </div>
            )}

            {opportunityExists === "No" && (
              <div>
                <label>
                  Business Division <span className="badge-required">Required</span>
                </label>
                <select {...register("businessdivision", { required: true })}>
                  {businessdivision.map((division) => (
                    <option key={division} value={division}>
                      {division}
                    </option>
                  ))}
                </select>
                {errors.businessdivision && (
                  <p className="text-red-500 text-sm">This field is required</p>
                )}

                <label>
                  Opportunity Name <span className="badge-required">Required</span>
                </label>
                <input type="text" {...register("opportunityname", { required: true, validate: (v) => !!v.trim() })} />
                {errors.opportunityname && (
                  <p className="text-red-500 text-sm">This field is required</p>
                )}

                <label>
                  Close Date <span className="badge-required">Required</span>
                </label>
                <input type="date" {...register("closedate", { required: true })} />
                {errors.closedate && (
                  <p className="text-red-500 text-sm">This field is required</p>
                )}

                <label>
                  Stage <span className="badge-required">Required</span>
                </label>
                <select {...register("stage", { required: true })}>
                  <option value="" className="text-gray-400">
                    Select option
                  </option>
                  <option value="Request">Request</option>
                  <option value="Quote Sent">Quote Sent</option>
                  <option value="Customer Querying Quote">Customer Querying Quote</option>
                  <option value="Order Received">Order Received</option>
                  <option value="Closed">Closed</option>
                </select>
                {errors.stage && (
                  <p className="text-red-500 text-sm">This field is required</p>
                )}

                <label>
                  Probability (%) <span className="badge-required">Required</span>
                </label>
                <input type="number" min={0} max={100} {...register("probability", { required: true, min: 0, max: 100 })} />
                {errors.probability && (
                  <p className="text-red-500 text-sm">Enter a probability from 0 to 100.</p>
                )}
              </div>
            )}
          </div>
        )}

        <div className="form-grid grid-2">
          <div>
            <label>Sales Territory</label>
            <select {...register("salesTerritory")}>
              <option value="" className="text-gray-400">
                Select option
              </option>
              <option value="SA">SA</option>
              <option value="VIC">VIC</option>
              <option value="NSW">NSW</option>
              <option value="QLD">QLD</option>
              <option value="WA">WA</option>
              <option value="TAS">TAS</option>
              <option value="NT">NT</option>
              <option value="ACT">ACT</option>
              <option value="FNQ">FNQ</option>
            </select>
          </div>
          <div>
            <label>Estimated Value (Haneco)</label>
            <input type="number" step="0.01" {...register("estimatedValue")} />
          </div>
        </div>

        <div>
          <label>Estimated Supply Date</label>
          <input type="date" {...register("estimatedSupplyDate")} />
        </div>

        <div>
          <label>
            Please select area type <span className="badge-required">Required</span>
          </label>
          <select {...register("dropdown", { required: true })}>
            <option value="" className="text-gray-400">
              Select option
            </option>
            <option value="Office Areas with ceiling lights only">
              Office Areas with ceiling lights only
            </option>
            <option value="Office Areas with individual Task Lights at desk">
              Office Areas with individual Task Lights at desk
            </option>
            <option value="Warehouse areas">Warehouse areas</option>
            <option value="Industrial Task Areas/Workshops">
              Industrial Task Areas/Workshops
            </option>
            <option value="Entry Foyer/Reception">Entry Foyer/Reception</option>
            <option value="Plant Rooms">Plant Rooms</option>
            <option value="External Carpark">External Carpark</option>
            <option value="Internal Carpark">Internal Carpark</option>
            <option value="Corridors & Circulation Areas">
              Corridors & Circulation Areas
            </option>
            <option value="Conference/Meeting Rooms">Conference/Meeting Rooms</option>
            <option value="Medical - Wards">Medical - Wards</option>
            <option value="Other Areas [PLEASE SPECIFY]">Other Areas [PLEASE SPECIFY]</option>
            <option value="Sports Lighting - Outdoors">Sports Lighting - Outdoors</option>
            <option value="Sports Lighting - Indoors">Sports Lighting - Indoors</option>
          </select>
          {errors.dropdown && (
            <p className="text-red-500 text-sm">This field is required</p>
          )}
        </div>

        {sportsAreas.includes(selectedAreaType) && (
          <div>
            <label>
              LDR Category <span className="badge-required">Required</span>
            </label>
            <select {...register("sportsArea", { required: true })}>
              <option value="" className="text-gray-400">
                --- Please select area type ---
              </option>
              {sportsAreaOptions.map((area) => (
                <option key={area} value={area}>
                  {area}
                </option>
              ))}
            </select>
            {errors.sportsArea && (
              <p className="text-red-500 text-sm">This field is required</p>
            )}
          </div>
        )}

        <div className="action-row">
          <button type="button" onClick={onBack} className="btn-outline">
            Back
          </button>
          <button type="button" onClick={handleNextClick} disabled={isAdvancing} className="btn-accent">
            {isAdvancing ? "Loading..." : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}
