import React from "react";
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
export default function LoginScreen({ matricula, setMatricula, password, setPassword, login, busy, error }) {
  return (
    <SafeAreaView style={s.root}>
      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
          <View style={s.hero}>
            <View style={s.brand}><Image source={require("./assets/logo-eixo.png")} style={s.logo} resizeMode="contain" accessibilityLabel="EIXO SP" /></View>
            <Text style={s.kicker}>●  CENTRAL DE GESTÃO OPERACIONAL</Text>
            <Text style={s.title}>Gestão de frota</Text>
            <Text style={s.subtitle}>Eixo SP</Text>
            <View style={s.map}>
              <Text style={s.mapLabel}>OPERAÇÃO EIXO SP</Text>
              <Image source={require("./assets/eixo-operacao.jpg")} style={s.mapImage} resizeMode="cover" accessibilityLabel="Fotografia da operação Eixo SP" />
            </View>
          </View>
          <View style={s.card}>
            <Text style={s.overline}>ACESSO À PLATAFORMA</Text>
            <Text style={s.welcome}>Bem-vindo</Text>
            <Text style={s.hint}>Entre com sua matrícula e senha para continuar.</Text>
            <Text style={s.label}>Matrícula</Text>
            <TextInput style={s.input} accessibilityLabel="Matrícula" placeholder="Sua matrícula" placeholderTextColor="#64748b" autoCapitalize="none" autoCorrect={false} autoComplete="username" value={matricula} onChangeText={setMatricula} editable={!busy} />
            <Text style={s.label}>Senha</Text>
            <TextInput style={s.input} accessibilityLabel="Senha" placeholder="Digite sua senha" placeholderTextColor="#64748b" secureTextEntry autoCapitalize="none" autoComplete="current-password" value={password} onChangeText={setPassword} editable={!busy} onSubmitEditing={() => { if (!busy && matricula.trim() && password) login(); }} />
            {error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
            <Pressable accessibilityRole="button" disabled={busy || !matricula.trim() || !password} onPress={login} style={({pressed}) => [s.button, (busy || !matricula.trim() || !password) && s.disabled, pressed && {opacity:.85}]}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.buttonText}>Entrar na plataforma</Text>}
            </Pressable>
            <Text style={s.secure}>Acesso protegido pelo Firebase</Text>
          </View>
          <Text style={s.footer}>EIXO SP · Uso interno</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  root:{flex:1,backgroundColor:"#f5f6fa"},flex:{flex:1},content:{flexGrow:1,paddingBottom:24},
  hero:{backgroundColor:"#283593",padding:24,paddingBottom:20,borderBottomWidth:4,borderBottomColor:"#facc15"},
  brand:{alignSelf:"flex-start",backgroundColor:"#fff",borderRadius:8,padding:10,marginBottom:20},
  logo:{width:156,height:34},kicker:{color:"#dce5ff",fontSize:10,fontWeight:"700",letterSpacing:1},
  title:{color:"#fff",fontSize:32,fontWeight:"800",marginTop:10},subtitle:{color:"#9bbcff",fontSize:32,fontWeight:"800"},
  map:{marginTop:16,backgroundColor:"#06486c",borderRadius:14,padding:10,borderWidth:1,borderColor:"#497694"},
  mapLabel:{color:"#fff",fontSize:10,fontWeight:"700",letterSpacing:1},mapImage:{width:"100%",aspectRatio:920/602,borderRadius:8,marginTop:8},
  card:{margin:20,marginBottom:10,padding:24,backgroundColor:"#fff",borderRadius:16,borderWidth:1,borderColor:"#e0e4ef",maxWidth:460,width:"90%",alignSelf:"center",elevation:3},
  overline:{color:"#55708c",fontSize:10,fontWeight:"800",letterSpacing:1.5},welcome:{color:"#102a43",fontSize:29,fontWeight:"800",marginTop:8},
  hint:{color:"#64788d",fontSize:14,marginTop:6,marginBottom:20},label:{color:"#29445f",fontSize:13,fontWeight:"700",marginBottom:8},
  input:{color:"#172b4d",backgroundColor:"#fff",borderWidth:1,borderColor:"#d4deea",borderRadius:10,minHeight:52,paddingHorizontal:14,fontSize:16,marginBottom:16},
  button:{backgroundColor:"#283593",borderRadius:10,minHeight:54,alignItems:"center",justifyContent:"center",marginTop:4},disabled:{opacity:.55},buttonText:{color:"#fff",fontSize:15,fontWeight:"800"},
  error:{color:"#b42318",backgroundColor:"#fff1f2",padding:10,borderRadius:8,marginBottom:10},secure:{color:"#52677b",textAlign:"center",fontSize:11,marginTop:18},footer:{color:"#64748b",fontSize:11,textAlign:"center"}
});
