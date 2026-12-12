package app.yotrip

import android.annotation.SuppressLint
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.TextSelectionColors
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.sp
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import androidx.core.view.WindowCompat
import coil.compose.AsyncImage
import coil.compose.SubcomposeAsyncImage
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import coil.request.ImageRequest
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import kotlinx.coroutines.delay

private val Night=OWVisual.space
private val NightSurface=OWVisual.surface
private val Moon=OWVisual.ink
private val MoonMuted=OWVisual.inkMuted
private val Paper=OWVisual.bg
private val Ink=OWVisual.ink
private val Coral=OWVisual.accent

class MainActivity:ComponentActivity(){
    override fun onCreate(savedInstanceState:Bundle?){
        super.onCreate(savedInstanceState)
        setContent{
            val vm:WorldModel=viewModel()
            val context=LocalContext.current
            val body=remember(vm.locale){runCatching{FontFamily(android.graphics.Typeface.createFromAsset(context.assets,if(vm.locale=="zh")"fonts/NotoSansSC.ttf" else "fonts/Manrope.ttf"))}.getOrDefault(FontFamily.SansSerif)}
            val display=body
            val base=Typography()
            val typography=base.copy(bodyLarge=base.bodyLarge.copy(fontFamily=body),bodyMedium=base.bodyMedium.copy(fontFamily=body),bodySmall=base.bodySmall.copy(fontFamily=body),labelLarge=base.labelLarge.copy(fontFamily=body),headlineLarge=base.headlineLarge.copy(fontFamily=display),headlineSmall=base.headlineSmall.copy(fontFamily=display),titleLarge=base.titleLarge.copy(fontFamily=display),titleMedium=base.titleMedium.copy(fontFamily=display))
            MaterialTheme(colorScheme=darkColorScheme(primary=Coral,onPrimary=OWVisual.accentInk,secondary=Coral,background=Paper,onBackground=Ink,surface=OWVisual.surface,onSurface=Ink,surfaceVariant=OWVisual.raised,onSurfaceVariant=OWVisual.inkMuted,outline=OWVisual.line,secondaryContainer=OWVisual.raised,onSecondaryContainer=Ink,
                onSecondary=OWVisual.accentInk,primaryContainer=OWVisual.raised,onPrimaryContainer=Ink,
                tertiary=Coral,onTertiary=OWVisual.accentInk,tertiaryContainer=OWVisual.raised,onTertiaryContainer=Ink,
                error=OWVisual.ink,errorContainer=OWVisual.raised,onError=OWVisual.accentInk,onErrorContainer=Ink,
                inverseSurface=OWVisual.ink,inverseOnSurface=OWVisual.accentInk,inversePrimary=OWVisual.inkFaint,surfaceTint=OWVisual.surface,
                surfaceContainerLowest=OWVisual.space,surfaceContainerLow=OWVisual.surface,surfaceContainer=OWVisual.surface,
                surfaceContainerHigh=OWVisual.raised,surfaceContainerHighest=OWVisual.raised),typography=typography){YoTrip(vm)}
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable fun YoTrip(vm:WorldModel=viewModel()) {
    val t=vm::t
    val needsBirthDate=vm.user?.optBoolean("birthDateRequired")==true
    val globePage=!needsBirthDate && vm.tab==0 && vm.route in listOf("","city","country","people")
    val activity=LocalContext.current as? ComponentActivity
    val view=LocalView.current
    val density=LocalDensity.current
    val keyboardHeight=WindowInsets.ime.getBottom(density)
    val layoutDirection=LocalLayoutDirection.current
    SideEffect {
        activity?.window?.let { window ->
            WindowCompat.getInsetsController(window,view).apply {
                isAppearanceLightStatusBars=false
                isAppearanceLightNavigationBars=false
            }
            if(android.os.Build.VERSION.SDK_INT<35){
                window.statusBarColor=(if(globePage)Night else Paper).toArgb()
                window.navigationBarColor=(if(globePage)Night else Paper).toArgb()
            }
        }
    }
    BackHandler(enabled=vm.route.isNotEmpty()){vm.back()}
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val frameHeight=constraints.maxHeight
        var restingHeight by remember(constraints.maxWidth){mutableIntStateOf(frameHeight)}
        SideEffect { if(keyboardHeight==0) restingHeight=frameHeight }
        val frameResize=(restingHeight-frameHeight).coerceAtLeast(0)
        Scaffold(modifier=Modifier.starlight(),containerColor=Color.Transparent,bottomBar={
            if(!needsBirthDate && vm.route!="conversation" && vm.route!="public")NavigationBar(
                modifier=Modifier.offset { IntOffset(0,frameResize) },
                containerColor=if(globePage)Night else Paper,tonalElevation=0.dp
            ) {
                listOf(0 to t("地球","Earth"),3 to t("社区","Community"),1 to t("聊天","Chat"),2 to t("我的","Profile")).forEach { (index,label) ->
                    NavigationBarItem(
                        selected=vm.tab==index,
                        onClick={vm.notice="";if(index==3)vm.enterCommunity();vm.tab=index;vm.route="";if(index==1){vm.newConversation=false;if(vm.requireLogin())vm.run{vm.refreshConversations()}};if(index==2)vm.ownProfile()},
                        icon={BadgedBox(badge={if(index==1 && vm.newConversation)Badge()}){PlanetIcon(index,vm.tab==index)}},
                        modifier=Modifier.semantics { contentDescription=label },
                        colors=NavigationBarItemDefaults.colors(indicatorColor=Color.Transparent)
                    )
                }
            }
        }) { padding ->
            val contentPadding=if(keyboardHeight>0) PaddingValues(
                start=padding.calculateStartPadding(layoutDirection),
                top=padding.calculateTopPadding(),
                end=padding.calculateEndPadding(layoutDirection),
                bottom=with(density){(keyboardHeight-frameResize).coerceAtLeast(0).toDp()}
            ) else padding
            Box(Modifier.fillMaxSize().padding(contentPadding)) {
                // One persistent globe across destinations; hidden surfaces are paused, never rebuilt.
                Box(Modifier.fillMaxSize().graphicsLayer{alpha=if(globePage)1f else 0f}){Explore(vm)}
                when(if(needsBirthDate)"auth" else vm.route){
                    "auth" -> Auth(vm)
                    "people" -> People(vm)
                    "public" -> PublicProfile(vm)
                    "conversation" -> ConversationView(vm)
                    "profile-gallery" -> NativeProfileCardEditor(vm,"gallery")
                    "profile-prompts" -> NativeProfileCardEditor(vm,"prompts")
                    "profile-cities" -> NativeServiceCities(vm)
                    "settings" -> Settings(vm)
                    "packages" -> PackageForm(vm)
                    "verification" -> VerificationForm(vm)
                    "posts" -> Community(vm)
                    else -> when(vm.tab){1->ConversationList(vm);2->OwnProfile(vm);3->Community(vm,global=true)}
                }
                if(vm.busy && !globePage)EarthLoading(Modifier.align(Alignment.TopCenter))
                if(vm.error.isNotEmpty())Box(Modifier.align(Alignment.TopCenter)){Status(vm.error,true){vm.error=""}}
                if(vm.notice.isNotEmpty())Box(Modifier.align(Alignment.BottomCenter).padding(12.dp)){Surface(shape=RoundedCornerShape(16.dp),color=OWVisual.surface){Text(vm.notice,color=OWVisual.ink,fontSize=14.sp,modifier=Modifier.padding(16.dp))}}
            }
        }
    }
    LaunchedEffect(vm.notice){val current=vm.notice;if(current.isNotEmpty()){delay(3200);if(vm.notice==current)vm.notice=""}}
    if(vm.route=="country" && vm.country!=null)ModalBottomSheet(onDismissRequest={vm.route=""},modifier=Modifier.clip(RoundedCornerShape(topStart=OWVisual.radii_card.dp,topEnd=OWVisual.radii_card.dp)).starlight(),shape=RoundedCornerShape(topStart=OWVisual.radii_card.dp,topEnd=OWVisual.radii_card.dp),containerColor=Color.Transparent){
        Column(Modifier.fillMaxWidth().fillMaxHeight(.85f)) {
            Header(vm,vm.country!!.localized("name",vm.locale))
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal=24.dp),verticalArrangement=Arrangement.spacedBy(18.dp)) {
                Column(verticalArrangement=Arrangement.spacedBy(6.dp)) {
                    Picture(vm.country!!.s("image"),220)
                    val credit=vm.country!!.o("imageCredit")
                    if(credit.s("source").startsWith("https://") && credit.s("licenseUrl").startsWith("https://")) {
                        val browser=LocalUriHandler.current
                        Row(horizontalArrangement=Arrangement.spacedBy(10.dp)) {
                            Text("${credit.localized("title",vm.locale)} · ${credit.s("author")}",modifier=Modifier.weight(1f).clickable{browser.openUri(credit.s("source"))},style=MaterialTheme.typography.bodySmall)
                            Text(credit.s("license"),modifier=Modifier.clickable{browser.openUri(credit.s("licenseUrl"))},style=MaterialTheme.typography.bodySmall)
                        }
                    }
                }
                Text(vm.country!!.localized("description",vm.locale),style=MaterialTheme.typography.bodyLarge)
                Text(vm.t("探索城市","Explore cities"),style=MaterialTheme.typography.titleLarge)
                vm.countryCities.forEach { place ->
                    OutlinedCard(onClick={vm.select(place)},modifier=Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                            Picture(place.s("image"),120)
                            Text(place.localized("name",vm.locale),style=MaterialTheme.typography.titleLarge)
                            Text(place.localized("description",vm.locale),maxLines=2)
                        }
                    }
                }
                OutlinedCard(modifier=Modifier.fillMaxWidth()) {
                    Column(Modifier.fillMaxWidth().padding(32.dp),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(12.dp)) {
                        Icon(Icons.Outlined.Lock,contentDescription=null,tint=Coral)
                        Text(vm.t("更多城市待解锁","More cities coming soon"),style=MaterialTheme.typography.titleLarge)
                    }
                }
                Spacer(Modifier.height(20.dp))
            }
        }
    }
    if(vm.route=="city" && vm.city!=null)ModalBottomSheet(onDismissRequest={vm.route=""},modifier=Modifier.clip(RoundedCornerShape(topStart=OWVisual.radii_card.dp,topEnd=OWVisual.radii_card.dp)).starlight(),shape=RoundedCornerShape(topStart=OWVisual.radii_card.dp,topEnd=OWVisual.radii_card.dp),containerColor=Color.Transparent){
        Column(Modifier.fillMaxWidth().fillMaxHeight(.67f).verticalScroll(rememberScrollState()).padding(24.dp),verticalArrangement=Arrangement.spacedBy(16.dp)){
            Row(verticalAlignment=Alignment.CenterVertically){Text(vm.city!!.localized("name",vm.locale),style=MaterialTheme.typography.headlineLarge,modifier=Modifier.weight(1f));LanguageMenu(vm)}
            Picture(vm.city!!.s("image"),220)
            Text(vm.city!!.localized("description",vm.locale))
            Action(t("寻觅当地人","Meet a local")){vm.startPeople()}
            OutlinedButton(onClick=vm::favorite,modifier=Modifier.fillMaxWidth()){Text(if(vm.city!!.s("id") in vm.favorites)t("取消收藏","Remove saved city") else t("收藏城市","Save city"))}
            OutlinedButton(onClick=vm::loadPosts,modifier=Modifier.fillMaxWidth()){Text(t("城市手记","City stories"))}
        }
    }
}

@Composable fun Status(value:String,error:Boolean=false,onDismiss:()->Unit){Surface(color=if(error)OWVisual.nope.copy(alpha=.16f) else OWVisual.like.copy(alpha=.16f)){Row(Modifier.fillMaxWidth().padding(start=14.dp),verticalAlignment=Alignment.CenterVertically){Text(value,Modifier.weight(1f),color=OWVisual.ink);IconButton(onClick=onDismiss){Icon(Icons.Outlined.Close,"Close",tint=OWVisual.ink)}}}}
@Composable fun Action(text:String,enabled:Boolean=true,onClick:()->Unit){Button(onClick=onClick,enabled=enabled,modifier=Modifier.fillMaxWidth().heightIn(min=OWVisual.spacing_touch.dp),shape=RoundedCornerShape(OWVisual.radii_control.dp)){Text(text,fontWeight=FontWeight.SemiBold)}}
@Composable fun Field(value:String,label:String,secret:Boolean=false,onChange:(String)->Unit){OutlinedTextField(value,onChange,label={Text(label)},modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(16.dp),visualTransformation=if(secret)androidx.compose.ui.text.input.PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None)}
@Composable private fun LanguageMenu(vm: WorldModel) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        TextButton(onClick = { expanded = true }) { Text(vm.languages.getValue(vm.interfaceLocale)) }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            vm.languages.forEach { (key, label) ->
                DropdownMenuItem(text = { Text(if (key == vm.interfaceLocale) "✓ $label" else label) },
                    onClick = { vm.setLanguage(key); expanded = false })
            }
        }
    }
}

@Composable fun Header(vm:WorldModel,title:String,showBack:Boolean=true,location:String?=null,back:()->Unit={vm.back()}){
    Row(Modifier.fillMaxWidth().padding(12.dp),verticalAlignment=Alignment.CenterVertically){
        if(showBack)IconButton(onClick=back){Icon(Icons.Outlined.ArrowBack,vm.t("返回","Back"))}
        Column(Modifier.weight(1f)){
            Text(title,style=MaterialTheme.typography.titleLarge)
            if(!location.isNullOrBlank())Row(Modifier.padding(top=4.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(4.dp)){
                Icon(Icons.Outlined.LocationOn,null,Modifier.size(14.dp),tint=MoonMuted)
                Text(location,style=MaterialTheme.typography.bodySmall,color=MoonMuted)
            }
        }
        LanguageMenu(vm)
    }
}
@Composable fun Form(vm:WorldModel,title:String,showBack:Boolean=true,location:String?=null,content:@Composable ColumnScope.()->Unit){Column(Modifier.fillMaxSize().starlight()){Header(vm,title,showBack=showBack,location=location);Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),verticalArrangement=Arrangement.spacedBy(14.dp),content=content)}}
@Composable fun NativePhoto(url:String,modifier:Modifier=Modifier,description:String?=null){
    val context=LocalContext.current
    val resolved=nativeMediaUrl(url)
    val request=ImageRequest.Builder(context).data(resolved).apply{if(sameMediaOrigin(resolved))addHeader("Authorization","Bearer ${SecureSession(context).get("access")}")}.build()
    SubcomposeAsyncImage(model=request,contentDescription=description,modifier=modifier.background(OWVisual.raised),contentScale=ContentScale.Crop,alignment=Alignment.TopCenter,loading={Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center){EarthLoading(diameter=24.dp)}},error={Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center){Icon(Icons.Outlined.ImageNotSupported,description,tint=OWVisual.inkMuted)}})
}
@Composable fun Picture(url:String,height:Int=180){if(url.isNotBlank())NativePhoto(url,Modifier.fillMaxWidth().height(height.dp).clip(RoundedCornerShape(OWVisual.radii_card.dp)))}
@Composable fun Explore(vm:WorldModel){
    val keyboard=LocalSoftwareKeyboardController.current
    LaunchedEffect(vm.query){if(vm.query.isNotBlank()){delay(300);vm.search()}}
    Box(Modifier.fillMaxSize().background(Night)) {
        Globe(vm)
        if(vm.tab==0 && vm.route in listOf("","country","city"))Column(Modifier.align(Alignment.TopCenter).fillMaxWidth().padding(horizontal=OWVisual.spacing_gutter.dp,vertical=OWVisual.spacing_gutter.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            OutlinedTextField(
                value=vm.query,onValueChange=vm::updateSearch,
                placeholder={Text(vm.t("搜索国家或城市","Search countries or cities"),maxLines=1)},
                trailingIcon={Row(verticalAlignment=Alignment.CenterVertically){
                    if(vm.query.isNotEmpty())IconButton(onClick={vm.updateSearch("")}){Icon(Icons.Outlined.Close,vm.t("清除搜索","Clear search"))}
                    IconButton(onClick={vm.search();keyboard?.hide()},modifier=Modifier.size(OWVisual.spacing_touch.dp)){
                        Box(Modifier.size(OWVisual.spacing_searchButton.dp).background(OWVisual.raised,CircleShape),contentAlignment=Alignment.Center){
                            Icon(Icons.Outlined.Search,vm.t("搜索","Search"))
                        }
                    }
                }},
                modifier=Modifier.fillMaxWidth(),singleLine=true,shape=RoundedCornerShape(50),
                keyboardOptions=KeyboardOptions(imeAction=ImeAction.Search),keyboardActions=KeyboardActions(onSearch={vm.search();keyboard?.hide()}),
                colors=OutlinedTextFieldDefaults.colors(focusedContainerColor=NightSurface.copy(alpha=.90f),unfocusedContainerColor=NightSurface.copy(alpha=.88f),focusedTextColor=Moon,unfocusedTextColor=Moon,focusedPlaceholderColor=MoonMuted,unfocusedPlaceholderColor=MoonMuted,focusedLeadingIconColor=Moon,unfocusedLeadingIconColor=Moon,focusedTrailingIconColor=MoonMuted,unfocusedTrailingIconColor=MoonMuted,cursorColor=Moon,selectionColors=TextSelectionColors(handleColor=Moon,backgroundColor=Moon.copy(alpha=.25f)),focusedBorderColor=Moon.copy(alpha=.42f),unfocusedBorderColor=Moon.copy(alpha=.16f))
            )
            if(vm.query.isNotBlank() && (vm.searching || vm.searchCompleted))Surface(shape=RoundedCornerShape(22.dp),color=NightSurface.copy(alpha=.97f),contentColor=Moon){
                Column(Modifier.fillMaxWidth().heightIn(max=320.dp).verticalScroll(rememberScrollState())){
                    if(vm.searching)EarthLoading()
                    if(vm.searchCompleted && vm.searchResults.isEmpty())Text(vm.t("没有找到，试试其他名称","No matches. Try another name."),Modifier.padding(20.dp))
                    vm.searchResults.forEach{place ->
                        TextButton(onClick={keyboard?.hide();vm.select(place)},modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(12.dp),colors=ButtonDefaults.textButtonColors(contentColor=Moon)){
                            Column(Modifier.weight(1f).padding(horizontal=12.dp,vertical=5.dp)){
                                Text(place.localized("name",vm.locale),style=MaterialTheme.typography.bodyLarge)
                                Text(when(place.s("kind")){"country"->vm.t("国家","Country");"city"->vm.t("城市","City");else->vm.t("景点","Place")},style=MaterialTheme.typography.bodySmall,color=MoonMuted)
                            }
                            Icon(Icons.Outlined.ChevronRight,null,Modifier.padding(end=12.dp))
                        }
                    }
                }
            }
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable fun Globe(vm:WorldModel){
    var web by remember{mutableStateOf<WebView?>(null)}
    val context=LocalContext.current
    fun command(value:JSONObject){web?.evaluateJavascript("window.YoTripGlobe&&window.YoTripGlobe.receive(${value});",null)}
    AndroidView(factory={
        WebView(context).apply {
            setBackgroundColor(OWVisual.space.toArgb());settings.javaScriptEnabled=true;settings.domStorageEnabled=false;settings.allowFileAccess=false;settings.allowContentAccess=false
            val loader=WebViewAssetLoader.Builder().addPathHandler("/assets/",WebViewAssetLoader.AssetsPathHandler(context)).build()
            webViewClient=object:WebViewClientCompat(){override fun shouldInterceptRequest(view:WebView,request:android.webkit.WebResourceRequest)=loader.shouldInterceptRequest(request.url);override fun shouldOverrideUrlLoading(view:WebView,request:android.webkit.WebResourceRequest)=request.url.host!="appassets.androidplatform.net"}
            addJavascriptInterface(object {
                @JavascriptInterface fun postMessage(raw:String) {
                    runCatching {
                        val event=JSONObject(raw)
                        if(event.optInt("bridgeVersion")!=1)return
                        post {
                            when(event.s("event")) {
                                "rendererReady" -> {
                                    command(json("bridgeVersion" to 1,"event" to "setMarkers","data" to json("places" to JSONArray(vm.places),"favoriteIds" to JSONArray(vm.favorites.toList()),"locale" to vm.interfaceLocale)))
                                    vm.savedCamera?.let { command(json("bridgeVersion" to 1,"event" to "restoreCamera","data" to it)) }
                                    command(json("bridgeVersion" to 1,"event" to "setActive","data" to json("active" to (vm.tab==0 && vm.route in listOf("","city","country")))))
                                }
                                "cameraChanged" -> {
                                    val data=event.o("data")
                                    vm.savedCamera=data
                                    if(data.has("centerCountry"))vm.rememberGlobePlace(data.optJSONObject("centerCity") ?: data.o("centerCountry"))
                                }
                                "countryLocked" -> vm.rememberGlobePlace(event.o("data").o("place"))
                                "placeSelected" -> {
                                    val data=event.o("data")
                                    vm.rememberGlobePlace(data.o("place"))
                                    val id=data.s("placeId",data.s("id",data.o("place").s("id")))
                                    val place=vm.places.firstOrNull{it.s("id")==id}
                                    when {
                                        place!=null -> vm.select(place)
                                        data.o("place").s("id").isNotBlank() -> vm.select(data.o("place"))
                                        data.s("geoName").isNotBlank() -> vm.showUnlistedCountry(data)
                                    }
                                }
                            }
                        }
                    }
                }
            },"AndroidGlobe")
            loadUrl("https://appassets.androidplatform.net/assets/globe/index.html");web=this
        }
    },modifier=Modifier.fillMaxSize())
    PauseWebViewWithActivity(web)
    LaunchedEffect(vm.places,vm.favorites,vm.interfaceLocale){command(json("bridgeVersion" to 1,"event" to "setMarkers","data" to json("places" to JSONArray(vm.places),"favoriteIds" to JSONArray(vm.favorites.toList()),"locale" to vm.interfaceLocale)))}
    LaunchedEffect(vm.globeCommand){vm.globeCommand?.let(::command)}
    LaunchedEffect(vm.tab,vm.route){command(json("bridgeVersion" to 1,"event" to "setActive","data" to json("active" to (vm.tab==0 && vm.route in listOf("","city","country")))))}
    DisposableEffect(Unit){onDispose{command(json("bridgeVersion" to 1,"event" to "setActive","data" to json("active" to false)));web?.removeJavascriptInterface("AndroidGlobe");web?.destroy()}}
}

@Composable fun People(vm:WorldModel){
    var chooseCities by remember{mutableStateOf(false)}
    var pendingCities by remember{mutableStateOf(setOf<String>())}
    var pendingCoverage by remember{mutableStateOf("any")}
    DiscoveryDeck(vm){pendingCities=vm.feedCities;pendingCoverage=vm.coverage;chooseCities=true}
    if(chooseCities)AlertDialog(
        onDismissRequest={chooseCities=false},
        modifier=Modifier.clip(RoundedCornerShape(OWVisual.radii_card.dp)).starlight(),
        shape=RoundedCornerShape(OWVisual.radii_card.dp),
        containerColor=Color.Transparent,
        title={Text(vm.t("选择服务城市","Choose service cities"))},
        text={Column(verticalArrangement=Arrangement.spacedBy(10.dp)){
            Row { FilterChip(selected=pendingCoverage=="any",onClick={pendingCoverage="any"},label={Text(vm.t("分别找人","Find separately"))});Spacer(Modifier.width(8.dp));FilterChip(selected=pendingCoverage=="all",onClick={pendingCoverage="all"},label={Text(vm.t("一人覆盖全部","One person, all cities"))}) }
            Column(Modifier.heightIn(max=300.dp).verticalScroll(rememberScrollState())) {
                vm.places.filter{it.s("kind")=="city"}.forEach { place ->
                    val selected=place.s("id") in pendingCities
                    Row(verticalAlignment=Alignment.CenterVertically){Checkbox(checked=selected,onCheckedChange={pendingCities=if(it)pendingCities+place.s("id") else pendingCities-place.s("id")});Text(place.localized("name",vm.locale))}
                }
            }
        }},
        confirmButton={TextButton(enabled=pendingCities.isNotEmpty(),onClick={vm.feedCities=pendingCities;vm.coverage=pendingCoverage;chooseCities=false;vm.restartPeople()}){Text(vm.t("开始随机浏览","Start random cards"))}},
        dismissButton={TextButton(onClick={chooseCities=false}){Text(vm.t("取消","Cancel"))}}
    )

}

@Composable fun ConversationList(vm:WorldModel){TravelConversations(vm)}

@Composable fun ConversationView(vm:WorldModel){TravelChat(vm)}

@Composable fun OwnProfile(vm:WorldModel){
    if(vm.user==null){Auth(vm);return}
    LaunchedEffect(vm.user?.s("id")){vm.ownProfile()}
    if(vm.profile.o("user").s("id")!=vm.user?.s("id")){Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center){EarthLoading()};return}
    NativeOwnerProfile(vm)
}
@Composable fun PublicProfile(vm:WorldModel){TravelPublicProfile(vm)}

fun profileRows(blocks:List<JSONObject>):List<List<JSONObject>> {
    val rows=mutableListOf<List<JSONObject>>();var half:JSONObject?=null
    blocks.forEach { block -> if(block.optInt("span")==2) {half?.let{rows.add(listOf(it))};half=null;rows.add(listOf(block))} else if(half!=null) {rows.add(listOf(half!!,block));half=null} else half=block }
    half?.let{rows.add(listOf(it))};return rows
}
@Composable fun RenderProfile(vm:WorldModel,resource:JSONObject,custom:JSONObject?=null,publicView:Boolean=false,hide:Set<String> = emptySet()){
    val profileLayout=custom?:resource.o("layout")
    Column(verticalArrangement=Arrangement.spacedBy(12.dp)) {
        profileRows(profileLayout.a("blocks").objects().filter{it.s("type") !in hide}.filter{!publicView || profileBlockVisible(resource,it)}).forEach { row ->
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(12.dp)) {
                row.forEach { block -> Box(Modifier.weight(1f)){ProfileBlockView(vm,resource,profileLayout,block,publicView)} }
                if(row.size==1 && row.first().optInt("span")==1)Spacer(Modifier.weight(1f))
            }
        }
    }
}
@Composable fun ProfileBlockView(vm:WorldModel,resource:JSONObject,profileLayout:JSONObject,block:JSONObject,publicView:Boolean=false){
    val source=resource.o("user");val type=block.s("type");val refs=block.a("refs").let{a->(0 until a.length()).map{a.optString(it)}}
    val accent=runCatching{Color(android.graphics.Color.parseColor(profileLayout.s("accent")))}.getOrDefault(Coral)
    Surface(color=if(publicView && profileLayout.s("theme")=="nocturne")Color.Transparent else OWVisual.bg,shape=RoundedCornerShape(16.dp),modifier=Modifier.fillMaxWidth()){
        Column(Modifier.padding(if(publicView)0.dp else if(block.s("size")=="expanded")24.dp else 16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(block.s("title").ifEmpty{blockTitle(vm,type)},style=MaterialTheme.typography.titleMedium,color=accent)
            when(type){
                "intro" -> Text(block.s("content").ifEmpty{source.s("bio")})
                "prompts" -> block.a("prompts").objects().filter{it.s("answer").isNotBlank()}.forEach{p->Text(p.s("question"),fontSize=13.sp,fontWeight=FontWeight.SemiBold,color=accent);Text(p.s("answer"))}
                "skills" -> Text(source.a("tags").join(" · "))
                "cities" -> Text(referencedResources(resource.a("places").objects().filter{it.s("id") in source.a("cityIds").let{a->(0 until a.length()).map{a.optString(it)}}},refs){it.s("id")}.joinToString(" · "){it.localized("name",vm.locale)})
                "gallery" -> block.a("refs").let{refs->(0 until refs.length()).forEach{Picture(refs.optString(it))}}
                "packages" -> referencedResources(resource.a("packages").objects(),refs){it.s("id")}.forEach{p->Text(p.s("title"));Text(p.s("description"));Text(p.s("price")+" "+p.s("currency")+" / "+p.s("unit"))}
                "posts" -> referencedResources(resource.a("posts").objects(),refs){it.s("id")}.forEach{p->Text(p.s("title"));Text(p.s("body"))}
                "social" -> source.a("socialLinks").objects().forEach{link->Text(link.s("label")+" · "+link.s("url"))}
                "experiences" -> Text(block.s("content",vm.t("编辑你的旅行故事","Add your travel story")))
            }
        }
    }
}
fun blockTitle(vm:WorldModel,type:String)=when(type){"intro"->vm.t("关于我","About");"prompts"->vm.t("旅行问答","Travel prompts");"gallery"->vm.t("照片","Gallery");"experiences"->vm.t("旅行经历","Experiences");"skills"->vm.t("特长与兴趣","Skills");"cities"->vm.t("服务城市","Cities");"packages"->vm.t("服务套餐","Services");"posts"->vm.t("我的动态","Stories");else->vm.t("社交链接","Social")}

@Composable fun Auth(vm:WorldModel) {
    var email by remember{mutableStateOf("")}
    var password by remember{mutableStateOf("")}
    var name by remember{mutableStateOf("")}
    var code by remember{mutableStateOf("")}
    var birthDate by remember(vm.user?.s("id")){mutableStateOf("")}
    val adult=remember(birthDate){
        runCatching{
            val date=java.time.LocalDate.parse(birthDate)
            val today=java.time.LocalDate.now(java.time.ZoneOffset.UTC)
            date.year>0 && birthDate.length==10 && java.time.Period.between(date,today).years>=18
        }.getOrDefault(false)
    }
    var mode by remember{mutableStateOf("login")}
    val required=vm.user?.optBoolean("birthDateRequired")==true
    Form(vm,vm.t("欢迎来到 YoTrip","Welcome to YoTrip"),showBack=!required){
        if(required||mode=="register"){
            Field(birthDate,vm.t("出生日期","Date of birth")+" (YYYY-MM-DD)"){birthDate=it.take(10)}
            Text(vm.t("须年满 18 周岁。出生日期不会公开，提交后无法自行修改。","You must be 18 or older. Your birth date stays private and cannot be edited."))
        }
        if(vm.tab==2 && vm.user==null){
            Text(vm.t("示例主页","Example profiles"),style=MaterialTheme.typography.titleLarge)
            TextButton(onClick={vm.openProfile("city-local-5898aa39e52faaa6a240dca8a91f336e-1")}){Text(vm.t("巴黎 · 演示当地人","Paris · Demo local"))}
            TextButton(onClick={vm.openProfile("city-local-cd934bdcf89a16b472f18f6bdd65af79-1")}){Text(vm.t("东京 · 演示当地人","Tokyo · Demo local"))}
            HorizontalDivider()
        }
        val existing=vm.user
        if(required){
            Action(vm.t("确认并继续","Confirm and continue"),!vm.busy&&adult){vm.run{
                vm.api.call("/me/birth-date","POST",json("birthDate" to birthDate))
                vm.resumeAccount()
            }}
            TextButton(onClick=vm::logout){Text(vm.t("退出登录","Sign out"))}
        }else if(existing!=null && !existing.optBoolean("verified")){
            Text(existing.s("email"))
            EmailCodeInput(vm,code,{code=it}){vm.api.call("/me/email/code","POST")}
            Action(vm.t("验证邮箱","Verify email"),!vm.busy&&code.length==6){vm.run{
                vm.api.call("/me/email/verify","POST",json("code" to code))
                vm.refreshVerification()
            }}
            TextButton(onClick=vm::logout){Text(vm.t("切换账号","Use another account"))}
        }else{
            Field(email,"Email"){email=it;code=""}
            if(mode=="register")Field(name,vm.t("姓名","Name")){name=it}
            if(mode!="login")EmailCodeInput(vm,code,{code=it},email.isNotBlank()&&(mode!="register"||adult)){
                if(mode=="register")vm.api.call("/auth/register/code","POST",json("email" to email.trim(),"birthDate" to birthDate))
                else vm.api.call("/auth/forgot","POST",json("email" to email.trim()))
            }
            Field(password,if(mode=="reset")vm.t("新密码","New password") else vm.t("密码","Password"),true){password=it}
            val action=when(mode){"register"->vm.t("创建账号","Create account");"reset"->vm.t("更新密码","Update password");else->vm.t("登录","Sign in")}
            Action(action,!vm.busy&&(mode!="register"||adult)&&(mode=="login"||code.length==6)){vm.run{
                when(mode){
                    "register"->vm.signedIn(vm.api.call("/auth/register","POST",json("email" to email.trim(),"password" to password,"name" to name,"code" to code,"birthDate" to birthDate)))
                    "reset"->{
                        vm.api.call("/auth/reset","POST",json("email" to email.trim(),"password" to password,"code" to code))
                        password="";code="";mode="login"
                        vm.notice=vm.t("密码已更新，请登录","Password updated. Please sign in.")
                    }
                    else->{code="";vm.signedIn(vm.api.call("/auth/login","POST",json("email" to email.trim(),"password" to password)))}
                }
            }}
            Row{
                TextButton(onClick={mode=if(mode=="login")"register" else "login";code="";birthDate=""},enabled=!vm.busy){Text(vm.t("注册 / 登录","Register / Sign in"))}
                if(mode=="login")TextButton(onClick={mode="reset";code="";password=""},enabled=!vm.busy){Text(vm.t("忘记密码","Forgot password"))}
            }
        }
    }
}

@Composable private fun EmailCodeInput(vm:WorldModel,code:String,onChange:(String)->Unit,enabled:Boolean=true,send:suspend()->Unit){
    Field(code,vm.t("邮箱验证码","Email verification code")){onChange(it.filter{digit->digit in '0'..'9'}.take(6))}
    TextButton(onClick={vm.run{send();vm.notice=vm.t("请查收邮箱，验证码 10 分钟内有效。","Check your email. Codes are valid for 10 minutes.")}},enabled=enabled&&!vm.busy){
        Text(vm.t("发送验证码","Send code"))
    }
}

@Composable private fun AccountEmailSettings(vm:WorldModel){
    val user=vm.user?:return
    val email=user.s("email")
    if(email.isBlank())return
    var action by remember{mutableStateOf("")}
    var code by remember(action){mutableStateOf("")}
    var password by remember(action){mutableStateOf("")}
    var confirmed by remember(action){mutableStateOf(false)}
    if(user.optBoolean("emailVerified"))Text(vm.t("邮箱已验证","Email verified"))
    else TextButton(onClick={action="verify"}){Text(vm.t("验证邮箱","Verify email"))}
    TextButton(onClick={action="password"}){Text(vm.t("修改密码","Change password"))}
    TextButton(onClick={action="close"}){Text(vm.t("注销账号","Close account"))}
    if(action.isNotBlank()){
        val closing=action=="close"
        val changing=action=="password"
        val title=if(closing)vm.t("注销账号","Close account") else if(changing)vm.t("修改密码","Change password") else vm.t("验证邮箱","Verify email")
        AlertDialog(onDismissRequest={if(!vm.busy)action=""},title={Text(title)},text={
            Column{
                Text(email)
                if(closing)Text(vm.t("注销后无法恢复，公开内容将下线，历史聊天记录会保留。","Closing is permanent. Public content will be taken down. Chat history is retained."))
                EmailCodeInput(vm,code,{code=it}){
                    when(action){
                        "close"->vm.api.call("/me/closure/code","POST")
                        "password"->vm.api.call("/auth/forgot","POST",json("email" to email))
                        else->vm.api.call("/me/email/code","POST")
                    }
                }
                if(changing)Field(password,vm.t("新密码","New password"),true){password=it}
                if(closing)Row(verticalAlignment=Alignment.CenterVertically){
                    Checkbox(confirmed,{confirmed=it},enabled=!vm.busy)
                    Text(vm.t("我确认注销此账号","I confirm account closure"))
                }
                if(vm.error.isNotBlank())Text(vm.error,color=MaterialTheme.colorScheme.error)
            }
        },confirmButton={
            TextButton(enabled=!vm.busy&&code.length==6&&(!closing||confirmed)&&(!changing||password.length>=8),
             onClick={vm.run{
                when(action){
                    "close"->{vm.api.call("/me/closure","POST",json("code" to code));vm.logout()}
                    "password"->{vm.api.call("/auth/reset","POST",json("email" to email,"code" to code,"password" to password));vm.logout()}
                    else->{vm.user=vm.api.call("/me/email/verify","POST",json("code" to code)).optJSONObject("user")}
                }
                action=""
            }}){Text(if(closing)vm.t("确认注销","Confirm closure") else title)}
        },dismissButton={TextButton(onClick={action=""},enabled=!vm.busy){Text(vm.t("取消","Cancel"))}})
    }
}

@Composable fun Settings(vm:WorldModel){
    val profileDetails=currentProfileDetails(vm)
    var name by remember{mutableStateOf(vm.user?.s("name").orEmpty())}
    var bio by remember{mutableStateOf(vm.user?.s("bio").orEmpty())}
    var tags by remember{mutableStateOf(vm.user?.a("tags")?.join(",").orEmpty())}
    var showCities by remember{mutableStateOf(false)}
    var school by remember{mutableStateOf(currentProfileDetails(vm).s("school"))}
    var education by remember{mutableStateOf(currentProfileDetails(vm).s("educationLevel"))}
    var gender by remember { mutableStateOf(vm.user?.s("gender").orEmpty()) }
    var genderMenu by remember { mutableStateOf(false) }
    val derivedAge=profileDetails.optInt("computedAge")
    val savedAge=profileDetails.optInt("age").takeIf{it>0}
    var showAge by remember { mutableStateOf(savedAge!=null) }
    var age by remember { mutableStateOf(savedAge?.toString().orEmpty()) }
    val ageValue=age.toIntOrNull()
    val invalidAge=age.isNotEmpty()&&(ageValue==null||ageValue !in 1..120)
    var educationMenu by remember{mutableStateOf(false)}
    var quote by remember{mutableStateOf(vm.user?.s("quote").orEmpty())}
    val portrait=rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()){uri->uri?.let{vm.upload(it,"public"){file->vm.run{vm.user=vm.api.call("/me","PATCH",json("avatar" to file.s("url")))}}}}
    if(showCities){NativeServiceCities(vm,onClose={showCities=false});return}
    Form(vm,vm.t("设置与个人资料","Settings & details")){
        Picture(vm.user?.s("avatar").orEmpty(),160)
        OutlinedButton(onClick={portrait.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))}){Text(vm.t("更换头像","Change portrait"))}
        Box {
            OutlinedButton(onClick={genderMenu=true},modifier=Modifier.fillMaxWidth()) {
                Text(vm.t("性别","Gender"),Modifier.weight(1f))
                Text(genderLabel(vm,gender).ifEmpty{vm.t("暂不填写","Prefer not to say")})
            }
            DropdownMenu(expanded=genderMenu,onDismissRequest={genderMenu=false}) {
                (listOf("")+profileGenders).forEach { value ->
                    DropdownMenuItem(
                        text={Text(genderLabel(vm,value).ifEmpty{vm.t("暂不填写","Prefer not to say")})},
                        onClick={gender=value;genderMenu=false},
                    )
                }
            }
        }
        if(derivedAge>0)Row(verticalAlignment=Alignment.CenterVertically){
            Text(vm.t("公开年龄","Show age on profile")+" · "+derivedAge,Modifier.weight(1f))
            Switch(checked=showAge,onCheckedChange={showAge=it})
        }else if(profileDetails.has("age")) OutlinedTextField(
            value=age,onValueChange={age=it},label={Text(vm.t("年龄","Age"))},
            keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number),
            modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(16.dp),singleLine=true,isError=invalidAge,
            supportingText={Text(if(invalidAge)vm.t("请输入 1 到 120 的整数。","Enter a whole number from 1 to 120.") else vm.t("选填，填写后会在个人主页展示。","Optional. Shown on your profile when provided."))},
        )
        Field(name,vm.t("姓名","Name")){name=it}
        Field(bio,vm.t("个人简介","Bio")){bio=it}
        Field(tags,vm.t("特长，逗号分隔","Skills, comma separated")){tags=it}
        if(vm.user?.canOfferServices()==true) Field(quote,vm.t("展示报价","Displayed quote")){quote=it}
        Field(school,vm.t("学校","School")){school=it.take(120)}
        Box{OutlinedButton(onClick={educationMenu=true},modifier=Modifier.fillMaxWidth()){Icon(Icons.Outlined.School,null);Spacer(Modifier.width(8.dp));Text(educationLabel(vm,education).ifBlank{vm.t("学历 · 暂不填写","Education · Prefer not to say")})};DropdownMenu(expanded=educationMenu,onDismissRequest={educationMenu=false}){(listOf("")+educationLevels).forEach{level->DropdownMenuItem(text={Text(educationLabel(vm,level).ifBlank{vm.t("暂不填写","Prefer not to say")})},onClick={education=level;educationMenu=false})}}}
        OutlinedButton(onClick={showCities=true},modifier=Modifier.fillMaxWidth()){Icon(Icons.Outlined.LocationOn,null);Spacer(Modifier.width(8.dp));Text(vm.t("服务城市","Service cities"),Modifier.weight(1f));Icon(Icons.Outlined.ChevronRight,null)}
        Action(vm.t("保存资料","Save details"),enabled=!invalidAge){
            vm.run {
                val details = json("name" to name, "bio" to bio, "tags" to JSONArray(tags.split(',').map{it.trim()}.filter{it.isNotEmpty()}),
                    "school" to school.trim(), "educationLevel" to (education.ifBlank{null}?:JSONObject.NULL))
                if (gender != vm.user?.s("gender").orEmpty()) details.put("gender", gender.ifBlank{null} ?: JSONObject.NULL)
                if(derivedAge>0)details.put("showAge",showAge)
                else if (profileDetails.has("age") && ageValue != savedAge) details.put("age", ageValue ?: JSONObject.NULL)
                if (vm.user?.canOfferServices() == true) details.put("quote", quote)
                vm.user = vm.api.call("/me", "PATCH", details)
                vm.profile = vm.api.call("/users/${vm.user!!.s("id")}")
                vm.notice = vm.t("已保存", "Saved")
            }
        }
        LanguageMenu(vm)
        GlobeCredits(vm)
        AccountEmailSettings(vm)
        OutlinedButton(onClick=vm::logout,modifier=Modifier.fillMaxWidth()){Text(vm.t("退出登录","Sign out"))}
    }
}

@Composable fun GlobeCredits(vm:WorldModel){
    var expanded by remember{mutableStateOf(false)}
    val browser=LocalUriHandler.current
    OutlinedButton(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth()){
        Text(vm.t("地球影像来源","Earth imagery credits"),Modifier.weight(1f))
        Icon(if(expanded)Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore,null)
    }
    if(expanded)Column(verticalArrangement=Arrangement.spacedBy(10.dp)){
        TextButton(onClick={browser.openUri(nativeMediaUrl("/api/v1/photo-credits"))}){Text(vm.t("摄影素材与来源","Photography credits"))}
        Text("Earth surface: NASA Earth Observatory / Reto Stöckli. Boundaries: Natural Earth, via world-atlas. NASA does not endorse this app.",style=MaterialTheme.typography.bodySmall)
        Text(vm.t("地表采用 2004 年卫星合成影像，云层包含在影像中，无实时昼夜变化。","Composite satellite imagery from 2004, with clouds in the texture and no live day/night cycle."),style=MaterialTheme.typography.bodySmall)
        listOf(
            vm.t("日间影像 · NASA","Day imagery · NASA") to "https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/"
        ).forEach{(label,url)->TextButton(onClick={browser.openUri(url)}){Text(label);Icon(Icons.Outlined.OpenInNew,null,Modifier.padding(start=8.dp).size(16.dp))}}
    }
}

@Composable fun PackageForm(vm:WorldModel){
    var title by remember{mutableStateOf("")}
    var description by remember{mutableStateOf("")}
    var price by remember{mutableStateOf("")}
    var currency by remember{mutableStateOf("USD")}
    var unit by remember{mutableStateOf("day")}
    var image by remember{mutableStateOf("")}
    var editing by remember{mutableStateOf<String?>(null)}
    var existing by remember{mutableStateOf(listOf<JSONObject>())}
    val photo=rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()){uri->uri?.let{vm.upload(it,"public"){file->image=file.s("url")}}}
    LaunchedEffect(Unit){vm.run{existing=vm.api.call("/packages?userId=${vm.user?.s("id")}").a("items").objects()}}
    fun submit(status:String){vm.run{
        vm.api.call(editing?.let{"/packages/$it"}?:"/packages",if(editing==null)"POST" else "PATCH",json("title" to title,"description" to description,"price" to price,"currency" to currency,"unit" to unit,"cityIds" to (vm.user?.a("cityIds")?:JSONArray()),"image" to image,"status" to status))
        existing=vm.api.call("/packages?userId=${vm.user?.s("id")}").a("items").objects();title="";description="";image="";editing=null
    }}
    Form(vm,vm.t("我的服务套餐","My services")){
        Field(title,vm.t("服务名称","Title")){title=it}
        Field(description,vm.t("服务内容","Description")){description=it}
        Field(price,vm.t("报价","Price")){price=it}
        Field(currency,vm.t("币种","Currency")){currency=it}
        Row(horizontalArrangement=Arrangement.spacedBy(10.dp)){
            listOf("day" to vm.t("天","Day"),"hour" to vm.t("小时","Hour"),"trip" to vm.t("整次","Trip")).forEach{(key,label)->FilterChip(selected=unit==key,onClick={unit=key},label={Text(label)})}
        }
        Picture(image)
        OutlinedButton(onClick={photo.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))}){Text(vm.t("添加套餐图片","Add service photo"))}
        Action(vm.t("保存草稿","Save draft")){submit("draft")}
        Action(vm.t("发布服务","Publish service")){submit("published")}
        existing.forEach { service ->
            Text(service.s("title")+" · "+service.s("status"))
            Row {
                TextButton(onClick={editing=service.s("id");title=service.s("title");description=service.s("description");price=service.s("price");currency=service.s("currency");unit=service.s("unit","day");image=service.s("image")}){Text(vm.t("编辑","Edit"))}
                TextButton(onClick={vm.run{vm.api.call("/packages/${service.s("id")}","PATCH",json("status" to "published"));existing=vm.api.call("/packages?userId=${vm.user?.s("id")}").a("items").objects()}}){Text(vm.t("发布","Publish"))}
                TextButton(onClick={vm.run{vm.api.call("/packages/${service.s("id")}","DELETE");existing=existing.filter{it.s("id")!=service.s("id")}}}){Text(vm.t("下架","Archive"))}
            }
        }
    }
}

@Composable fun VerificationForm(vm:WorldModel) {
    if (vm.user?.s("accountType") == "demo") {
        Form(vm, vm.t("演示账号", "Demo account")) { Text(vm.t("演示账号由平台管理", "Demo accounts are managed by the platform")) }
        return
    }
    var kind by remember { mutableStateOf(if (vm.user?.s("accountType") == "agency") "agency" else "guide") }
    var photo by remember { mutableStateOf<android.net.Uri?>(null) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) photo = uri
    }
    Form(vm, vm.t("资质认证", "Professional credentials")) {
        Row {
            listOf("guide" to vm.t("专业向导", "Professional guide"), "agency" to vm.t("旅行社", "Travel agency")).forEach { (value, label) ->
                TextButton(enabled = !vm.busy, onClick = {
                    if (kind != value) { kind = value; photo = null }
                }) { Text(if (kind == value) "✓ $label" else label) }
            }
        }
        Text(vm.t("上传后立即认证，其他登录用户可查看照片。平台不核验，请先遮挡隐私信息。",
            "Your role is active immediately. Signed-in users can see this photo. Hide personal details. YoTrip does not verify credentials."))
        if (vm.user?.s("accountType") == kind) {
            Text(vm.t("认证已生效", "Role active"))
            CredentialPhoto(vm, vm.user?.s("credentialPhotoId").orEmpty())
        }
        OutlinedButton(enabled = !vm.busy, onClick = { picker.launch(arrayOf("image/jpeg", "image/png", "image/webp")) }) {
            Text(vm.t("选择一张资质证照片", "Select one credential photo"))
        }
        photo?.let { selected ->
            coil.compose.AsyncImage(model=selected, contentDescription=vm.t("资质证照片","Credential photo"),
                modifier=Modifier.fillMaxWidth().heightIn(max=250.dp))
            Action(vm.t("上传并展示资质证", "Upload and share credential"), !vm.busy) {
                val selectedKind = kind
                vm.run {
                    val file = vm.api.upload(selected, "credential")
                    vm.api.call("/verification", "POST", json("kind" to selectedKind, "photoId" to file.s("id"), "sharePhoto" to true))
                    vm.user = vm.api.call("/me")
                    photo = null
                }
            }
        }
    }
}

@Composable fun Community(vm:WorldModel,global:Boolean=false){
    var communityPosts by remember{mutableStateOf(listOf<JSONObject>())}
    var storyCity by remember{mutableStateOf("")}
    var pickingCity by remember{mutableStateOf(false)}
    val filter=if(global)vm.communityPlace else null
    suspend fun refreshCommunity(){
        val path=filter?.let {
            val key=if(it.s("kind")=="city")"cityId" else "countryId"
            "/posts?$key="+android.net.Uri.encode(it.s("id"))
        } ?: "/posts"
        val items=vm.api.call(path).a("items").objects()
        if(vm.communityPlace==filter)communityPosts=items
    }
    LaunchedEffect(global,filter){if(global){communityPosts=emptyList();vm.run{refreshCommunity()}}}
    var title by remember{mutableStateOf("")}
    var body by remember{mutableStateOf("")}
    var images by remember{mutableStateOf(listOf<String>())}
    var commentPost by remember{mutableStateOf<JSONObject?>(null)}
    var comments by remember{mutableStateOf(listOf<JSONObject>())}
    var comment by remember{mutableStateOf("")}
    val photo=rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()){uri->uri?.let{if(vm.requireLogin())vm.upload(it,"public"){file->images=images+file.s("url")}}}
    val cityId=if(global)storyCity else vm.city?.s("id").orEmpty()
    val location=if(global)filter?.localized("name",vm.locale) else vm.city?.localized("name",vm.locale)
    Form(vm,if(global)vm.t("社区","Community") else vm.t("城市手记","City stories"),showBack=!global,location=location){
        if(global && filter!=null){
            OutlinedButton(onClick={vm.communityPlace=null}){Text(vm.t("全部地点","All places"))}
        }
        if(global)Box {
            OutlinedButton(onClick={pickingCity=true}){
                Text(vm.places.firstOrNull{it.s("id")==storyCity}?.localized("name",vm.locale) ?: vm.t("选择城市","Choose a city"))
            }
            DropdownMenu(expanded=pickingCity,onDismissRequest={pickingCity=false}){
                vm.places.filter{it.s("kind")=="city"}.forEach{city->
                    DropdownMenuItem(text={Text(city.localized("name",vm.locale))},onClick={storyCity=city.s("id");pickingCity=false})
                }
            }
        }
        Field(title,vm.t("标题","Title")){title=it}
        Field(body,vm.t("分享你的经历","Share your story")){body=it}
        images.forEach{Picture(it)}
        OutlinedButton(onClick={photo.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))}){Text(vm.t("添加照片","Add photo"))}
        Action(vm.t("提交审核","Submit for review")){
            if(global && cityId.isBlank()){
                vm.notice=vm.t("请选择城市","Choose a city")
            }else if(vm.requireLogin())vm.run{
                val submission=vm.api.call("/posts","POST",json("cityId" to cityId,"title" to title,"body" to body,"images" to JSONArray(images)))
                if(submission.s("reviewStatus")=="pending")vm.notice=vm.t("手记已提交审核，通过后自动发布。","Story submitted. It will be published once approved.")
                title="";body="";images=emptyList()
                if(global)refreshCommunity() else vm.posts=vm.api.call("/posts?cityId=$cityId").a("items").objects()
            }
        }
        (if(global)communityPosts else vm.posts).forEach { post ->
            OutlinedCard {
                Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                    TextButton(onClick={vm.openProfile(post.s("userId"))}){Text(post.o("author").s("name"))}
                    Text(post.s("title"),style=MaterialTheme.typography.titleLarge)
                    Text(post.s("body"))
                    post.a("images").let{photos->(0 until photos.length()).forEach{Picture(photos.optString(it))}}
                    Row {
                        TextButton(onClick={
                            if(!global)vm.like(post)
                            else if(vm.requireLogin())vm.run{
                                vm.api.call("/posts/${post.s("id")}/like",if(post.optBoolean("liked"))"DELETE" else "PUT")
                                refreshCommunity()
                            }
                        }){Text("Likes ${post.optInt("likes")}")}
                        TextButton(onClick={commentPost=post;vm.run{comments=vm.api.call("/posts/${post.s("id")}/comments").a("items").objects()}}){Text(vm.t("评论","Comments"))}
                        TextButton(onClick={vm.report("post",post.s("id"),"Story report")}){Text(vm.t("举报","Report"))}
                    }
                }
            }
        }
        commentPost?.let { post ->
            Text(vm.t("评论：","Comments: ")+post.s("title"))
            comments.forEach{Text(it.s("body"))}
            Field(comment,vm.t("写评论","Write a comment")){comment=it}
            Action(vm.t("发送评论","Send comment")){
                if(vm.requireLogin())vm.run{vm.api.call("/posts/${post.s("id")}/comments","POST",json("body" to comment));comment="";comments=vm.api.call("/posts/${post.s("id")}/comments").a("items").objects()}
            }
        }
    }
}
