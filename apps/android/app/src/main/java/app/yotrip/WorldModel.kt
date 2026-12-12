package app.yotrip

import android.app.Application
import android.net.Uri
import androidx.compose.runtime.*
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.room.Room
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.util.UUID

class WorldModel(app:Application):AndroidViewModel(app) {
    val api=Api(app)
    private val prefs=app.getSharedPreferences("preferences",0)
    private val cache=Room.databaseBuilder(app,LocalCache::class.java,"yotrip-cache").build().cache()
    val languages = linkedMapOf("zh" to "简体中文", "zh-TW" to "繁體中文", "en" to "English",
        "es" to "Español", "fr" to "Français", "de" to "Deutsch")
    private val preferred = app.resources.configuration.locales[0] ?: java.util.Locale.getDefault()
    var interfaceLocale by mutableStateOf(
        prefs.getString("locale", null)?.takeIf { it in languages } ?: when (preferred.language) {
            "zh" -> if (preferred.script == "Hant" || (preferred.script != "Hans" &&
                preferred.country in setOf("HK", "MO", "TW"))) "zh-TW" else "zh"
            "fr", "es", "de" -> preferred.language
            else -> "en"
        }
    )
        private set
    val locale get() = if (interfaceLocale.startsWith("zh")) "zh" else "en"
    private val translations = mutableMapOf<String, JSONObject>()
    var tab by mutableIntStateOf(0)
    var route by mutableStateOf("")
    var error by mutableStateOf("")
    var notice by mutableStateOf("")
    var busy by mutableStateOf(false)
    var user by mutableStateOf<JSONObject?>(null)
    var places by mutableStateOf(listOf<JSONObject>())
    var favorites by mutableStateOf(setOf<String>())
    var query by mutableStateOf("")
    var searchResults by mutableStateOf(listOf<JSONObject>())
    var searchCompleted by mutableStateOf(false)
    var searching by mutableStateOf(false)
    var city by mutableStateOf<JSONObject?>(null)
    var country by mutableStateOf<JSONObject?>(null)
    var countryCities by mutableStateOf(listOf<JSONObject>())
    var people by mutableStateOf(listOf<JSONObject>())
    var personIndex by mutableIntStateOf(0)
    var peopleLoading by mutableStateOf(false)
    var peopleError by mutableStateOf("")
    var feedGeneration by mutableIntStateOf(0)
    var connectingPerson by mutableStateOf("")
    var resumeConnectId by mutableStateOf("")
    private var pendingConnect:JSONObject?=null
    private var pendingGeneration=0
    private var loadingGeneration:Int?=null
    var feedId="";var cursor:String?=null
    var exhausted by mutableStateOf(false)
    var feedCities by mutableStateOf(setOf<String>())
    var coverage by mutableStateOf("any")
    var conversations by mutableStateOf(listOf<JSONObject>())
    var conversation by mutableStateOf<JSONObject?>(null)
    var messages by mutableStateOf(listOf<JSONObject>())
    val outgoing=mutableStateMapOf<String,JSONObject>()
    var messagesLoading by mutableStateOf(false)
    var historyLoading by mutableStateOf(false)
    var hasOlderMessages by mutableStateOf(false)
    var messageError by mutableStateOf("")
    private var initializedMessagesId=""
    val threadMessages:List<JSONObject> get() {
        val id=conversation?.s("id")
        val confirmed=messages.map{it.s("clientMessageId")}.toSet()
        return (messages+outgoing.values.filter{it.s("conversationId")==id && it.s("clientMessageId") !in confirmed}).sortedWith(compareBy<JSONObject>{it.optInt("sequence",Int.MAX_VALUE)}.thenBy{it.s("createdAt")})
    }
    var profile by mutableStateOf(JSONObject())
    var draft by mutableStateOf(JSONObject())
    var layout by mutableStateOf(JSONObject())
    var posts by mutableStateOf(listOf<JSONObject>())
    var newConversation by mutableStateOf(false)
    var online by mutableStateOf(false)
    var globeCommand by mutableStateOf<JSONObject?>(null)
    var savedCamera:JSONObject?=null
    private var pendingGlobePlace:JSONObject?=null
    var communityPlace by mutableStateOf<JSONObject?>(null)

    fun rememberGlobePlace(place:JSONObject) {
        pendingGlobePlace=place
    }

    fun enterCommunity() {
        if(tab==0) pendingGlobePlace?.let { place ->
            communityPlace=place.takeIf{it.s("kind") in setOf("city","country") && it.s("id").isNotBlank()}
            pendingGlobePlace=null
        }
    }
    var profileReturnRoute=""
    var authReturnRoute=""
    private val connecting=mutableSetOf<String>()
    fun t(zh: String, en: String): String {
        val language = interfaceLocale
        if (language == "zh") return zh
        if (language == "en") return en
        val strings = translations.getOrPut(language) {
            val assets = getApplication<Application>().assets
            runCatching {
                assets.open("globe/locales/$language.json").bufferedReader().use { JSONObject(it.readText()) }
            }.getOrElse { JSONObject() }
        }
        return strings.optString(en, en)
    }
    fun setLanguage(language: String) {
        if (language !in languages) return
        interfaceLocale = language
        prefs.edit().putString("locale", language).apply()
    }
    fun run(block:suspend()->Unit){viewModelScope.launch{busy=true;error="";try{block()}catch(e:Exception){error=e.message?:"Request failed"}finally{busy=false}}}
    init {
        api.onEvent={event -> viewModelScope.launch{
            when(event.s("event")){
                "connected" -> {online=true;runCatching{refreshConversations();conversation?.let{loadMessages()}}}
                "disconnected" -> {online=false;delay(3000);if(user!=null)api.connect()}
                "conversation.read" -> runCatching{refreshConversations()}
                "message.created","conversation.created" -> runCatching{refreshConversations();if(conversation!=null)loadMessages()}
                "people-feed.changed" -> if(route=="people" || route=="public" && profileReturnRoute=="people")resetPeopleFeed()
            }
        }}
        run {
            cache.get("places")?.let{places=JSONObject(it).a("items").objects()}
            val loaded=api.call("/places");places=loaded.a("items").objects();cache.put(CachedResource("places",loaded.toString()))
            if(api.session.get("access").isNotEmpty()) {user=api.call("/me");if(user?.optBoolean("birthDateRequired")!=true){refreshFavorites();refreshConversations();api.connect()}}
        }
    }
    fun requireLogin():Boolean {if(user==null){authReturnRoute=route;route="auth";return false};return true}
    fun back(){route=when(route){"public"->if(profileReturnRoute=="auth" && user!=null)"" else profileReturnRoute;"auth"->{pendingConnect=null;resumeConnectId="";authReturnRoute};"people"->"city";else->""}}
    fun updateSearch(value:String){query=value;searchResults=emptyList();searchCompleted=false;searching=false}
    fun search(){
        val term=query.trim()
        if(term.isEmpty()){updateSearch(query);return}
        searching=true
        run{try{
            val encoded=java.net.URLEncoder.encode(term,"UTF-8")
            val items=listOf("country","city").flatMap{kind->
                api.call("/places?q=$encoded&kind=$kind").a("items").objects().filter{it.s("kind")==kind}
            }
            if(query.trim()==term){searchResults=items;searchCompleted=true}
        }finally{if(query.trim()==term)searching=false}}
    }
    fun select(place:JSONObject){
        rememberGlobePlace(place)
        globeCommand=json("bridgeVersion" to 1,"event" to "focusPlace","data" to json("place" to place))
        updateSearch("")
        when(place.s("kind")) {
            "city" -> {city=place;route="city"}
            "attraction" -> run{city=api.call("/places/${place.s("parentId")}");route="city"}
            "country" -> run{country=api.call("/places/${place.s("id")}");countryCities=api.call("/places?parentId=${place.s("id")}&kind=city").a("items").objects();route="country"}
        }
    }
    fun showUnlistedCountry(data:JSONObject){
        val name=data.s("geoName")
        if(name.isBlank())return
        val nameZh=data.s("geoNameZh").ifBlank{name}
        country=json("id" to "geo-${data.s("geoId")}","kind" to "country","name" to json("zh" to nameZh,"en" to name),"description" to json("zh" to "这个国家的资料暂未收录，更多介绍与城市内容正在准备中。你可以返回地球继续探索。","en" to "This country has not been added yet. Its introduction and cities are being prepared. Return to the globe to keep exploring."),"image" to "")
        countryCities=emptyList();route="country"
    }
    suspend fun refreshFavorites(){favorites=api.call("/favorites").a("items").objects().map{it.s("id")}.toSet()}
    fun favorite(){if(!requireLogin())return;city?.let{c->run{api.call("/favorites/${c.s("id")}",if(c.s("id") in favorites)"DELETE" else "PUT");refreshFavorites()}}}
    fun startPeople(){feedCities=setOf(city?.s("id").orEmpty()).filter{it.isNotBlank()}.toSet();coverage="any";restartPeople()}
    fun restartPeople(){route="people";resetPeopleFeed()}
    private fun resetPeopleFeed(){feedGeneration++;people=emptyList();personIndex=0;feedId="";cursor=null;exhausted=false;peopleError="";pendingConnect=null;resumeConnectId="";viewModelScope.launch{loadPeople()}}
    fun retryPeople(){viewModelScope.launch{loadPeople()}}
    private suspend fun loadPeople(){
        val generation=feedGeneration
        if(loadingGeneration==generation)return
        val selectedCity=city?.s("id")?:return
        loadingGeneration=generation;peopleLoading=true;peopleError=""
        try {
            val result=api.call("/cities/$selectedCity/people-feed"+(if(feedId.isNotEmpty())"?feedId=$feedId&cursor=${cursor.orEmpty()}" else "?cityIds=${feedCities.sorted().joinToString(",")}&coverage=$coverage"))
            if(generation!=feedGeneration)return
            feedId=result.s("feedId");cursor=if(result.isNull("nextCursor"))null else result.s("nextCursor");exhausted=result.optBoolean("exhausted",cursor==null)
            people=people+result.a("items").objects().filter{p->people.none{it.s("id")==p.s("id")}}
        }catch(e:Exception){if(generation==feedGeneration)peopleError=e.message.orEmpty()}
        finally{if(generation==feedGeneration){peopleLoading=false;loadingGeneration=null}}
    }
    fun next(){if(personIndex<people.size)personIndex++;if(people.size-personIndex<3 && !exhausted)retryPeople()}
    fun advancePerson(id:String,generation:Int){if(generation==feedGeneration && people.getOrNull(personIndex)?.s("id")==id)next()}
    fun ensureConnectAuth(p:JSONObject):Boolean {
        if(user?.optBoolean("verified")==true)return true
        pendingConnect=p;pendingGeneration=feedGeneration;authReturnRoute=route;route="auth";return false
    }
    private fun resumePendingConnect(){pendingConnect?.let{p->if(user?.optBoolean("verified")==true && pendingGeneration==feedGeneration){pendingConnect=null;if(route=="people" && people.getOrNull(personIndex)?.s("id")==p.s("id"))resumeConnectId=p.s("id") else connectPerson(p)}}}
    fun refreshVerification(){run{user=api.call("/me");if(user?.optBoolean("verified")!=true)throw IllegalStateException(t("请先验证邮箱。","Verify your email first."));route=authReturnRoute;resumePendingConnect()}}
    suspend fun connectForSwipe(p:JSONObject):Boolean {
        val personId=p.s("id")
        if(!ensureConnectAuth(p) || personId in connecting)return false
        connecting.add(personId);connectingPerson=personId;peopleError=""
        val personCities=p.a("cityIds").let{a->(0 until a.length()).map{a.optString(it)}}
        val cityId=feedCities.firstOrNull{it in personCities}?:city?.s("id")
        val generation=feedGeneration
        return try{api.call("/conversations/direct","POST",json("userId" to personId,"cityId" to cityId,"restoreRemoved" to true));newConversation=true;notice=t("已加入对话，继续探索","Added to chats. Keep exploring.");viewModelScope.launch{runCatching{refreshConversations()}};true}
        catch(e:Exception){if(generation==feedGeneration)peopleError=e.message.orEmpty();false}
        finally{connecting.remove(personId);if(connectingPerson==personId)connectingPerson=""}
    }
    fun connectPerson(p:JSONObject){if(!ensureConnectAuth(p))return;val generation=feedGeneration;viewModelScope.launch{if(connectForSwipe(p)){if(route=="people")advancePerson(p.s("id"),generation)}else if(route!="people")error=peopleError}}
    fun openProfile(id:String){notice="";val source=route;run{profile=api.call("/users/$id");profileReturnRoute=source;route="public"}}
    fun ownProfile(){if(!requireLogin())return;run{profile=api.call("/users/${user!!.s("id")}");route=""}}
    suspend fun refreshConversations(){val result=api.call("/conversations");conversations=result.a("items").objects();cache.put(CachedResource("conversations",result.toString()))}
    fun openConversation(c:JSONObject){conversation=c;messages=emptyList();initializedMessagesId="";hasOlderMessages=false;messageError="";route="conversation";viewModelScope.launch{messagesLoading=true;try{cache.get("messages:${c.s("id")}")?.let{if(conversation?.s("id")==c.s("id"))messages=JSONObject(it).a("items").objects().sortedBy{it.optInt("sequence")}};loadMessages()}catch(e:Exception){messageError=e.message.orEmpty()}finally{messagesLoading=false}}}
    suspend fun loadMessages(){
        val id=conversation?.s("id")?:return
        val result=api.call("/conversations/$id/messages");if(conversation?.s("id")!=id)return
        val incoming=result.a("items").objects()
        if(initializedMessagesId!=id){hasOlderMessages=!result.isNull("nextCursor") && result.s("nextCursor").isNotBlank();initializedMessagesId=id}
        messages=(messages+incoming).distinctBy{it.s("id")}.sortedBy{it.optInt("sequence")};cache.put(CachedResource("messages:$id",json("items" to JSONArray(messages)).toString()))
        messages.forEach{outgoing.remove(it.s("clientMessageId"))}
        messages.lastOrNull()?.let{api.call("/conversations/$id/read","PUT",json("sequence" to it.optInt("sequence")))}
    }
    fun history(){if(historyLoading)return;val id=conversation?.s("id")?:return;val first=messages.firstOrNull()?.optInt("sequence")?:return;viewModelScope.launch{historyLoading=true;try{val value=api.call("/conversations/$id/messages?before=$first");if(conversation?.s("id")==id){messages=(value.a("items").objects()+messages).distinctBy{it.s("id")}.sortedBy{it.optInt("sequence")};hasOlderMessages=!value.isNull("nextCursor") && value.s("nextCursor").isNotBlank()}}catch(e:Exception){messageError=e.message.orEmpty()}finally{historyLoading=false}}}
    fun send(body:String,type:String="text",data:JSONObject?=null,clientId:String=UUID.randomUUID().toString()){
        if(body.isBlank() || outgoing[clientId]?.s("delivery")=="sending")return
        val id=conversation?.s("id")?:return
        val pending=json("id" to "local-$clientId","conversationId" to id,"senderId" to user?.s("id"),"clientMessageId" to clientId,"sequence" to Int.MAX_VALUE,"createdAt" to Instant.now().toString(),"type" to type,"body" to body,"data" to (data?:JSONObject()),"delivery" to "sending")
        outgoing[clientId]=pending
        viewModelScope.launch{try{val result=api.call("/conversations/$id/messages","POST",json("clientMessageId" to clientId,"type" to type,"body" to body,"data" to (data?:JSONObject())));if(conversation?.s("id")==id)messages=(messages+result).distinctBy{it.s("id")}.sortedBy{it.optInt("sequence")};outgoing.remove(clientId);runCatching{refreshConversations()}}catch(e:Exception){outgoing[clientId]=JSONObject(pending.toString()).put("delivery","failed")}}
    }
    fun retryMessage(m:JSONObject){send(m.s("body"),m.s("type"),m.o("data"),m.s("clientMessageId"))}
    fun editProfileCard(section:String){if(!requireLogin() || section !in listOf("gallery","prompts"))return;run{draft=api.call("/profile/draft");layout=JSONObject(draft.o("layout").toString());route="profile-$section"}}
    suspend fun saveDraft(){draft=api.call("/profile/draft","PUT",json("revision" to draft.optInt("revision"),"layout" to layout));layout=JSONObject(draft.o("layout").toString())}
    fun loadPosts(){run{posts=api.call("/posts?cityId=${city?.s("id").orEmpty()}").a("items").objects();route="posts"}}
    fun like(p:JSONObject){if(!requireLogin())return;run{api.call("/posts/${p.s("id")}/like",if(p.optBoolean("liked"))"DELETE" else "PUT");posts=api.call("/posts?cityId=${city?.s("id").orEmpty()}").a("items").objects()}}
    fun report(type:String,id:String,reason:String){if(!requireLogin())return;run{api.call("/reports","POST",json("targetType" to type,"targetId" to id,"reason" to reason));notice=t("举报已提交","Report submitted")}}
    fun block(id:String){run{api.call("/blocks/$id","PUT");notice=t("已拉黑","Blocked");route=""}}
    fun upload(uri:Uri,purpose:String,onUploaded:(JSONObject)->Unit){run{onUploaded(api.upload(uri,purpose))}}
    fun logout(){run{runCatching{api.call("/auth/logout","POST",json("refreshToken" to api.session.get("refresh")))};api.disconnect();api.session.clear();cache.clear();user=null;pendingConnect=null;resumeConnectId="";outgoing.clear();conversations=emptyList();messages=emptyList();favorites=emptySet();profile=JSONObject();draft=JSONObject();route=""}}
    fun signedIn(value:JSONObject){api.saveSession(value);run{resumeAccount()}}
    suspend fun resumeAccount(){
        user=api.call("/me")
        if(user?.optBoolean("birthDateRequired")==true)return
        route=if(pendingConnect!=null && user?.optBoolean("verified")!=true)"auth" else authReturnRoute;if(tab==2 && route.isEmpty())profile=api.call("/users/${user!!.s("id")}");refreshFavorites();refreshConversations();api.connect();resumePendingConnect()
    }
}
